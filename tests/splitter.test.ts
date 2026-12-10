import { describe, expect, it } from "vitest";
import { splitStatements, isProcedureOrFunction, isQueryOrCall } from "@/lib/detection/splitter";

const PG_FUNCTION = `
CREATE OR REPLACE PROCEDURE aprobar(p_id INT)
LANGUAGE plpgsql
AS $$
BEGIN
    UPDATE pedidos SET estado = 'APROBADO;CONFIABLE' WHERE id = p_id;
END;
$$;
`;

const MYSQL_PROCEDURE = `
DELIMITER //
CREATE PROCEDURE total_pedidos()
BEGIN
    SELECT COUNT(*) FROM pedidos;
END//
DELIMITER ;
`;

describe("splitStatements (postgres)", () => {
  it("keeps a dollar-quoted function as a single statement", () => {
    const statements = splitStatements(PG_FUNCTION.trim(), "postgres");
    expect(statements).toHaveLength(1);
    expect(statements[0]).toMatch(/^CREATE OR REPLACE PROCEDURE/);
    expect(statements[0]).toContain("$$");
    expect(statements[0]).toContain("APROBADO;CONFIABLE");
  });

  it("does not split on semicolons inside single quotes", () => {
    const statements = splitStatements("INSERT INTO t VALUES ('a;b;c'); SELECT 1;", "postgres");
    expect(statements).toHaveLength(2);
    expect(statements[0]).toBe("INSERT INTO t VALUES ('a;b;c')");
  });

  it("skips comments and keeps trailing statement without semicolon", () => {
    const statements = splitStatements("-- leading comment\nSELECT 1;\n/* block */ SELECT 2", "postgres");
    expect(statements).toEqual(["SELECT 1", "SELECT 2"]);
  });

  it("supports tagged dollar quotes and does not close on $$ inside strings", () => {
    const script = "CREATE FUNCTION f() RETURNS void AS $body$\nBEGIN\n  PERFORM 1; -- inner ;\nEND;\n$body$ LANGUAGE plpgsql;";
    const statements = splitStatements(script, "postgres");
    expect(statements).toHaveLength(1);
    expect(statements[0]).toContain("$body$");
  });
});

describe("splitStatements (mysql)", () => {
  it("keeps a DELIMITER procedure as a single statement", () => {
    const statements = splitStatements(MYSQL_PROCEDURE.trim(), "mysql");
    expect(statements).toHaveLength(1);
    expect(statements[0]).toMatch(/^CREATE PROCEDURE/);
    expect(statements[0]).toContain("SELECT COUNT(*) FROM pedidos");
  });

  it("splits plain statements on semicolons", () => {
    const statements = splitStatements("CREATE TABLE a (id INT);\nINSERT INTO a VALUES (1);", "mysql");
    expect(statements).toHaveLength(2);
  });
});

describe("statement classifiers", () => {
  it("classifies procedures and functions", () => {
    expect(isProcedureOrFunction("CREATE PROCEDURE p() BEGIN SELECT 1; END")).toBe(true);
    expect(isProcedureOrFunction("CREATE OR REPLACE FUNCTION f() RETURNS INT AS $$ BEGIN RETURN 1; END $$")).toBe(true);
    expect(isProcedureOrFunction("CREATE TABLE t (id INT)")).toBe(false);
  });

  it("classifies queries and calls", () => {
    expect(isQueryOrCall("SELECT * FROM t")).toBe(true);
    expect(isQueryOrCall("WITH c AS (SELECT 1) SELECT * FROM c")).toBe(true);
    expect(isQueryOrCall("CALL p(1)")).toBe(true);
    expect(isQueryOrCall("SHOW TABLES")).toBe(true);
    expect(isQueryOrCall("CREATE TABLE t (id INT)")).toBe(false);
  });
});
