# Informe técnico — SchemaBridge: persistencia políglota con agentes IA

**Curso:** Bases de Datos II · **Docente:** Manolo Pajaro Borras
**Autor:** Diego Andres Mendoza Campo
**Repositorio:** github.com/Sarag1/SchemaBridge (rama `develop`)
**Fecha:** diciembre de 2026

---

## 1. Resumen del proyecto

SchemaBridge es una aplicación web que recibe un script SQL (MySQL o PostgreSQL), detecta automáticamente su dialecto, corrige sus errores con un agente de IA (Gemini), puebla las tablas con la cantidad exacta de registros que indica el usuario y migra el esquema y los datos hacia los tres paradigmas NoSQL: documental (MongoDB), columnar (Apache Cassandra) y grafos (Neo4j). Todo el flujo se ejecuta contra cinco motores reales corriendo en Docker.

La interfaz cubre los módulos exigidos: carga de script `.sql` con previsualización editable, control numérico de registros por tabla (1–50), panel de ejecución en tiempo real vía Server-Sent Events (la interfaz nunca se congela) y visor de auditoría con dialecto, puntajes, diff corregido vs. original, esquema verificado y justificaciones de modelado por motor.

Las evidencias de este informe provienen de dos corridas reales de la interfaz con los scripts de `ejemplos_sql/`:

| Corrida | Script | Dialecto detectado | Registros/tabla | Duración total |
|---|---|---|---|---|
| A | `ejemplos_sql/mysql_ventas.sql` (3 errores intencionales) | MySQL · 28 pts vs PostgreSQL · 0 | 5 | 16-17 s |
| B | `ejemplos_sql/postgres_universidad.sql` (3 errores intencionales) | PostgreSQL | 5 | 20,9 s |

## 2. Arquitectura

Aplicación Next.js (App Router) en TypeScript con separación de responsabilidades en tres capas: interfaz (`src/app`, `src/components`), agentes de IA (`src/lib/agents`, `src/lib/pipeline`) y capa de datos (`src/lib/db`). Un único `docker-compose.yml` levanta los cinco servicios.

```mermaid
flowchart LR
    U[Interfaz web\nNext.js + SSE] --> R[POST /api/pipeline]
    R --> P[Orquestador\npipeline/run.ts]
    P --> D0[Detección ponderada\ndialecto MySQL/PostgreSQL]
    D0 --> C[Agente corrector\nGemini + validación real]
    C --> I[Materialización +\ninformation_schema]
    I --> PO[Agente poblador\norden topológico]
    PO --> Q[Consultas del usuario\nen el motor origen]
    Q --> M[Agente MongoDB]
    Q --> CA[Agente Cassandra]
    Q --> N[Agente Neo4j]
    subgraph Docker
      PG[(PostgreSQL 16)] ; MY[(MySQL 8)] ; MO[(MongoDB 7)] ; CA2[(Cassandra 4.1)] ; NE[(Neo4j 5)]
    end
    C -.valida en.-> PG & MY
    I -.inspecciona.-> PG & MY
    PO -.inserta en.-> PG & MY
    M --> MO ; CA --> CA2 ; N --> NE
```

Antes de gastar una sola llamada de Gemini, el orquestador hace preflight de los cinco motores (origen SQL + los tres destinos NoSQL): si un contenedor está caído, la corrida falla en segundos con un mensaje claro en lugar de descubrirlo en la fase 4.

## 3. Fases del flujo (con capturas de la corrida A)

### Fase 0 — Detección de dialecto

El script se limpia (comentarios y literales protegidos) y se evalúan patrones ponderados por motor. La corrida A puntúa MySQL 28 (AUTO_INCREMENT, ENGINE=InnoDB, DEFAULT CHARSET, DELIMITER, UNSIGNED, funciones MySQL) contra 0 de PostgreSQL; la corrida B puntúa PostgreSQL (SERIAL, dollar-quoting, LANGUAGE plpgsql) contra 0 de MySQL.

![Interfaz con el script cargado](docs/capturas/01_interfaz_script_cargado.png)

![Detección del dialecto MySQL con patrones y puntajes](docs/capturas/03_deteccion_dialecto.png)

![Detección del dialecto PostgreSQL en la segunda corrida](docs/capturas/11_deteccion_postgres.png)

### Fase 1 — Validación real y autocorrección

El script se valida contra el motor Docker real (transacción con ROLLBACK en PostgreSQL; base de datos desechable en MySQL). Si falla, el agente corrector envía el error real del motor a Gemini y repite hasta 3 intentos.

La corrida A corrigió los tres errores intencionales en el intento 1 (≈2 s):

- falta de coma antes de `total`,
- `REFFERENCES` → `REFERENCES`,
- tipo inexistente `TINYINTX` → `DECIMAL(10,2)`.

![Diff original vs corregido con líneas eliminadas en rojo y añadidas en verde](docs/capturas/04_original_vs_corregido.png)

![Ejecución en curso: consola de eventos sin bloquear la interfaz](docs/capturas/02_ejecucion_en_curso.png)

### Fase 2 — Materialización e inspección del catálogo

El DDL corregido se aplica en la base de datos sandbox y el esquema se lee del catálogo real (`information_schema`), no del texto: 3 tablas, 2 FK y 1 rutina en ambas corridas. Las vistas quedan fuera del catálogo (`table_type = 'BASE TABLE'`) para que el poblador nunca intente poblarlas.

![Esquema verificado con PK y FK leídas del motor](docs/capturas/05_esquema_verificado.png)

### Fase 3 — Poblado sintético exacto

El orden de inserción es topológico (padres antes que hijos: `clientes → pedidos → detalle_pedidos`); Gemini solo rellena valores. El contrato es **cantidad exacta**: cada tabla queda con exactamente 5 registros, y si un intento falla, las tablas se limpian antes de reintentar. Verificado en el motor (corrida A):

```
$ docker exec mysql_validador mysql -uroot -p -N -B -e "USE sandbox; ..."
clientes         5
pedidos          5
detalle_pedidos  5
```

Corrida B (PostgreSQL): `estudiantes 5 · cursos 5 · inscripciones 5`, verificado con `psql`.

![Detalle por paso con las duraciones de cada agente](docs/capturas/09_detalle_por_paso.png)

## 4. Migraciones NoSQL con justificación de modelado

Cada agente analiza las relaciones descubiertas y decide el modelo; la justificación se muestra en la interfaz y se copia a continuación tal como la produjo el agente.

### MongoDB (documental)

> "Se ha mantenido la colección `clientes` independiente y se ha creado una colección `pedidos` que embebe los detalles de los pedidos como un array de subdocumentos, ya que la relación 1:N entre pedido y detalle_pedidos es fuerte y dependiente."

2 colecciones: `clientes` (5 docs, referenciada por identificador) y `pedidos` (5 docs con `detalles` embebidos). La consulta equivalente del usuario (`SELECT c.nombre, COUNT(pe.id) ... GROUP BY`) se tradujo a un agregado con `$lookup` + `$size` y devolvió los 5 clientes con su conteo.

![Estrategia documental de MongoDB con justificación y consulta equivalente](docs/capturas/06_mongodb.png)

Verificación en el contenedor:

```
$ docker exec mongo_destino mongosh --quiet migracion_poliglota --eval '...'
5 docs en clientes | 5 docs en pedidos | pedidos[0].detalles.length=1
```

### Apache Cassandra (columnar)

> "Se modela una tabla desnormalizada basada en las consultas orientadas a lectura. Para evitar JOINs, agrupamos los datos utilizando `cliente_id` como partition key y `pedido_id` como clustering column, duplicando la información necesaria del cliente para permitir conteos eficientes sin cruzar tablas."

Keyspace `migracion_poliglota`, tabla `clientes_pedidos (cliente_id int, cliente_nombre text, pedido_id int, ..., PRIMARY KEY (cliente_id, pedido_id))`, 5 filas cargadas. La consulta equivalente se resolvió con un `GROUP BY` sobre la partition key y devolvió los 5 clientes.

![Estrategia columnar de Cassandra con CREATE TABLE y consulta equivalente](docs/capturas/07_cassandra.png)

```
$ docker exec cassandra_destino cqlsh -e "SELECT COUNT(*) FROM migracion_poliglota.clientes_pedidos;"
 count
-------
     5
```

### Neo4j (grafos)

> "Se modelan las entidades principales como nodos (:Cliente, :Pedido, :DetallePedido). Las relaciones reflejan las claves foráneas: los clientes realizan pedidos mediante la relación [:REALIZO] y los pedidos contienen detalles mediante la relación [:CONTIENE]."

15 nodos y 10 relaciones dirigidas, cargados con propiedades en Cypher. La consulta equivalente se tradujo a `MATCH (c:Cliente) OPTIONAL MATCH (c)-[:REALIZO]->(pe:Pedido) RETURN c.nombre, COUNT(pe) AS pedidos` y devolvió los 5 clientes con conteo correcto.

![Estrategia de grafos con justificación y consulta Cypher equivalente](docs/capturas/08_neo4j.png)

Grafo inspeccionado visualmente en Neo4j Browser:

![Grafo en Neo4j Browser con los 15 nodos y 10 relaciones](docs/capturas/10_neo4j_grafo.png)

```
$ docker exec neo4j_destino cypher-shell -u neo4j -p *** --format plain \
    "MATCH (n) RETURN count(n); MATCH ()-[r]->() RETURN count(r);"
15 nodos · 10 relaciones
```

## 5. Infraestructura, arquitectura y seguridad

- **Docker reproducible:** `docker-compose.yml` con los cinco servicios (pg_validador :5433, mysql_validador :3307, mongo_destino :27017, cassandra_destino :9042, neo4j_destino :7474/7687), healthchecks por servicio y todos los puertos publicados únicamente en `127.0.0.1`.
- **Credenciales:** la clave `GEMINI_API_KEY` vive solo en `.env` (excluido de git); el repo entrega `.env.example` sin claves. Las credenciales de los contenedores son locales de demostración.
- **Modularidad:** interfaz / agentes / capa de datos en carpetas separadas; cada motor con su adaptador (`src/lib/db/*`), cada agente con su módulo (`src/lib/agents/*`).
- **API endurecida:** la ruta `/api/pipeline` valida cuerpo JSON, Content-Type y Origin, rechaza corridas concurrentes (409) y no expone la clave en ningún log.
- **Reintentos:** el cliente Gemini reintenta errores transitorios (503/429/red) con backoff escalonado 2/6/12 s y timeout HTTP de 90 s por llamada.

## 6. Calidad y pruebas

- 55 pruebas unitarias (Vitest) en verde: detección, splitter (DELIMITER, dollar-quoting, literales), toposort, diff, extracción de cercas de código, validación de registros y contrato completo de la ruta HTTP (400/409/415/403 y stream SSE).
- `typecheck` y `lint` en verde; build de producción en verde.
- Batería end-to-end adversarial verificada en vivo: scripts con `CREATE DATABASE`/`USE`, vistas, nombres reservados (`order`) y consultas precedidas de comentarios — casos que antes rompían las fases 2–3 y hoy se manejan explícitamente.

## 7. Cómo reproducir esta evidencia

1. `git clone https://github.com/Sarag1/SchemaBridge && cd SchemaBridge`
2. `docker compose up -d --wait` (los healthchecks esperan a Cassandra)
3. `cp .env.example .env` y poner tu `GEMINI_API_KEY`
4. `pnpm install && pnpm dev`
5. Abrir `http://localhost:3000`, pulsar la demo **MySQL** (o cargar `ejemplos_sql/mysql_ventas.sql`), dejar 5 registros y pulsar **Ejecutar pipeline políglota**. Repetir con la demo **PostgreSQL**.

## 8. Decisiones de diseño documentadas

- **Interfaz en Next.js en lugar de Tkinter/PyQt/Django:** decisión consciente de entregar una aplicación web real (SSE, despliegue en cualquier hosting) en lugar de una app de escritorio; el flujo multi-agente y las verificaciones contra Docker son exactamente los exigidos por la guía.
- **Modelo Gemini:** `gemini-3.5-flash-lite` (tier ligero); la elección se documenta en `src/lib/detection/patterns.ts`.
- **Cantidad exacta:** el poblador exige exactamente N registros por tabla (limpieza + reintento), interpretación literal del requisito "cantidad exacta de registros" de la guía.
