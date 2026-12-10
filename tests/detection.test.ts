import { describe, expect, it } from "vitest";
import { cleanSqlForDetection } from "@/lib/detection/clean";
import { detectDialect } from "@/lib/detection/detect";

const MYSQL_SCRIPT = `
CREATE TABLE clientes (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    ciudad VARCHAR(80)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE pedidos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    cliente_id INT UNSIGNED,
    FOREIGN KEY (cliente_id) REFERENCES clientes(id)
);

DELIMITER //
CREATE PROCEDURE total_pedidos()
BEGIN
    SELECT IFNULL(SUM(total), 0) FROM pedidos;
END//
DELIMITER ;
`;

const POSTGRES_SCRIPT = `
CREATE TABLE estudiantes (
    id SERIAL PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    documento JSONB
);

CREATE OR REPLACE PROCEDURE inscribir(p_id INT)
LANGUAGE plpgsql
AS $$
BEGIN
    UPDATE cursos SET cupos = cupos - 1 WHERE id = p_id;
END;
$$;

SELECT nombre FROM estudiantes WHERE nombre ILIKE 'A%';
`;

describe("cleanSqlForDetection", () => {
  it("strips line and block comments", () => {
    const clean = cleanSqlForDetection("SELECT 1; -- AUTO_INCREMENT comment\n/* ENGINE=InnoDB */ SELECT 2;");
    expect(clean).not.toContain("AUTO_INCREMENT");
    expect(clean).not.toContain("ENGINE");
    expect(clean).toContain("SELECT 1;");
  });

  it("empties string literals but keeps the quotes", () => {
    const clean = cleanSqlForDetection("INSERT INTO t VALUES ('AUTO_INCREMENT inside a string');");
    expect(clean).not.toContain("AUTO_INCREMENT inside");
  });
});

describe("detectDialect", () => {
  it("detects MySQL from weighted patterns", () => {
    const detail = detectDialect(MYSQL_SCRIPT);
    expect(detail.dialect).toBe("mysql");
    expect(detail.mysqlScore).toBeGreaterThan(detail.postgresScore);
    expect(detail.mysqlFindings).toContain("AUTO_INCREMENT (+5)");
    expect(detail.mysqlFindings).toContain("ENGINE=... (+5)");
    expect(detail.mysqlFindings).toContain("DELIMITER (procedures) (+5)");
  });

  it("detects PostgreSQL from weighted patterns", () => {
    const detail = detectDialect(POSTGRES_SCRIPT);
    expect(detail.dialect).toBe("postgres");
    expect(detail.postgresScore).toBeGreaterThan(detail.mysqlScore);
    expect(detail.postgresFindings).toContain("SERIAL / BIGSERIAL (+5)");
    expect(detail.postgresFindings).toContain("dollar-quoted $$...$$ (+5)");
    expect(detail.postgresFindings).toContain("LANGUAGE plpgsql (+5)");
  });

  it("ignores dialect keywords hidden in comments or strings", () => {
    const tricky = "-- AUTO_INCREMENT mentioned in a comment\nINSERT INTO t VALUES ('SERIAL is fun');\n";
    const clean = cleanSqlForDetection(tricky);
    expect(clean).not.toMatch(/AUTO_INCREMENT/);
    const detail = detectDialect(tricky);
    expect(detail.mysqlFindings).toEqual([]);
    expect(detail.postgresFindings).toEqual([]);
  });

  it("defaults to mysql on a neutral script", () => {
    const detail = detectDialect("CREATE TABLE t (id INT PRIMARY KEY, name VARCHAR(50));");
    expect(detail.dialect).toBe("mysql");
    expect(detail.mysqlScore).toBe(detail.postgresScore);
  });

  it("cleans literals before comments so comment markers inside strings cannot hide dialect signals", () => {
    const detail = detectDialect("SELECT '#ignore'; CREATE TABLE t(id SERIAL);");
    expect(detail.dialect).toBe("postgres");
    expect(detail.postgresScore).toBe(5);
    expect(detail.mysqlScore).toBe(0);
  });

  it("keeps detection signals intact when a literal contains a -- marker", () => {
    const detail = detectDialect("INSERT INTO t VALUES ('a--b'); CREATE TABLE t2(id INT AUTO_INCREMENT);");
    expect(detail.dialect).toBe("mysql");
    expect(detail.mysqlFindings).toContain("AUTO_INCREMENT (+5)");
  });
});
