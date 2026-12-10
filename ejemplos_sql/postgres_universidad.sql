-- Script PostgreSQL de demostración con errores intencionales para la autocorrección
CREATE TABLE estudiantes (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    email VARCHAR(120) UNIQUE
);

CREATE TABLE cursos (
    id SERIAL PRIMARY KEY,
    titulo VARCHAR(120) NOT NULL,
    cupos INT NOT NULL DEFAULT 30
);

CREATE TABLE inscripciones (
    id SERIAL PRIMARY KEY,
    estudiante_id INT REFERENCES estudiantes(id),
    curso_id INT REFERENCES cursos(id),
    fecha TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    nota NUMERIC(4,2) -- ERROR INTENCIONAL 1: falta coma antes de "nota"
);

CREATE OR REPLACE FUNCTION ajustar_cupos(p_curso INT)
RETURNS VOID
LANGUAGE plpgsql
AS $$
BEGIN
    UPDATE cursos SET cupos = cupos - 1 WHERE id = p_curso AND cupos > 0;
END;
$$;

-- ERROR INTENCIONAL 2: columna inexistente (error semántico)
SELECT titulo, professor FROM cursos;

-- ERROR INTENCIONAL 3: paréntesis sin cerrar
INSERT INTO cursos (titulo, cupos VALUES ('Base de Datos II', 40);

SELECT e.nombre, c.titulo
FROM estudiantes e
JOIN inscripciones i ON i.estudiante_id = e.id
JOIN cursos c ON c.id = i.curso_id;
