# SchemaBridge

Pipeline de **persistencia políglota con agentes de IA** para Bases de Datos II: recibe un script SQL
(MySQL o PostgreSQL), detecta su dialecto con patrones ponderados, valida contra el motor real en
Docker, autocorrige errores con Gemini, puebla las tablas con la cantidad de registros que el usuario
elija y migra el esquema y los datos hacia **MongoDB**, **Apache Cassandra** y **Neo4j**, generando
además consultas equivalentes con resultados reales en cada paradigma.

## Requisitos

- Node.js 20+
- pnpm (`npm install -g pnpm`)
- Docker (con Docker Compose v2)
- Una API key de Gemini: <https://aistudio.google.com/apikey>

## Instalación paso a paso

```bash
# 1. Clonar e instalar dependencias
git clone https://github.com/DiegoMendozaMEG/SchemaBridge.git
cd SchemaBridge
pnpm install

# 2. Levantar los 5 motores de base de datos contenedorizados
#    (Cassandra tarda ~60 s en aceptar conexiones; --wait espera los healthchecks)
docker compose up -d --wait

# 3. Configurar la API key
cp .env.example .env
# Edita .env y coloca tu GEMINI_API_KEY real. Nunca subas .env al repositorio.

# 4. Arrancar la interfaz web
pnpm dev
```

Abre <http://localhost:3000>.

## Uso

1. Carga un script `.sql` con el botón **Cargar archivo .sql**, pega uno directamente en el editor,
   o usa una **demo con errores intencionales** (MySQL o PostgreSQL) para ver la autocorrección.
2. Elige la cantidad de **registros por tabla** (1 a 50).
3. Pulsa **Ejecutar pipeline políglota**: la consola muestra en vivo qué agente está trabajando.
4. Explora las pestañas de resultados: dialecto detectado con puntaje, script original vs corregido
   (con descarga), esquema verificado desde `information_schema`, y la justificación de modelado de
   cada motor NoSQL con sus consultas equivalentes.

Hay dos scripts de prueba listos en [`ejemplos_sql/`](ejemplos_sql/): uno de MySQL y uno de
PostgreSQL, cada uno con 3+ tablas relacionadas y errores intencionales documentados para demostrar
la autocorrección de principio a fin.

## Arquitectura

```
docker-compose.yml   5 motores con healthchecks: PostgreSQL (:5433), MySQL (:3307),
                    MongoDB (:27017), Cassandra (:9042), Neo4j (:7474/:7687)
src/app/             Interfaz web (Next.js) y API /api/pipeline (SSE en vivo)
src/lib/detection/  Patrones ponderados por dialecto, limpieza y splitter de sentencias
src/lib/agents/     Los 6 agentes: corrector, inspector, poblador, MongoDB, Cassandra, Neo4j
src/lib/db/         Conexión a los motores (pg, mysql2, mongo, neo4j, cqlsh vía docker exec)
src/lib/schema/     Orden topológico determinista desde el grafo de FKs
tests/              Tests unitarios (vitest) de la lógica pura
```

Separación de responsabilidades: **UI** (`src/app`, `src/components`) · **agentes IA**
(`src/lib/agents`) · **capa de bases de datos** (`src/lib/db`).

## Verificación

```bash
pnpm test        # tests unitarios (detección, splitter, orden topológico, validación)
pnpm typecheck   # TypeScript estricto
pnpm build       # build de producción
```

## Seguridad

- `GEMINI_API_KEY` solo vive en `.env` (nunca en el código ni en el repositorio; `.gitignore`
  lo excluye y existe una plantilla `.env.example`).
- Todos los motores corren en contenedores sandbox desechables: cada ejecución del pipeline
  reinicia el esquema (`DROP`/`CREATE`), por lo que ninguna corrida contamina la siguiente.
