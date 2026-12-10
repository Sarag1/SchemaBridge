import { describe, expect, it } from "vitest";
import { topologicalTableOrder } from "@/lib/schema/toposort";
import type { SchemaInfo } from "@/types/pipeline";

function schema(tables: string[], relations: SchemaInfo["relations"]): SchemaInfo {
  return {
    tables: Object.fromEntries(tables.map((t) => [t, { columns: [], primaryKeys: [] }])),
    relations,
    routines: [],
  };
}

describe("topologicalTableOrder", () => {
  it("orders parents before children in a linear chain", () => {
    const s = schema(["pedidos", "clientes", "detalle"], [
      { fromTable: "pedidos", fromColumn: "cliente_id", toTable: "clientes", toColumn: "id" },
      { fromTable: "detalle", fromColumn: "pedido_id", toTable: "pedidos", toColumn: "id" },
    ]);
    const order = topologicalTableOrder(s);
    expect(order.indexOf("clientes")).toBeLessThan(order.indexOf("pedidos"));
    expect(order.indexOf("pedidos")).toBeLessThan(order.indexOf("detalle"));
  });

  it("keeps unrelated tables anywhere but present", () => {
    const s = schema(["auditoria", "clientes", "pedidos"], [
      { fromTable: "pedidos", fromColumn: "cliente_id", toTable: "clientes", toColumn: "id" },
    ]);
    const order = topologicalTableOrder(s);
    expect(order.sort()).toEqual(["auditoria", "clientes", "pedidos"]);
    expect(order.indexOf("clientes")).toBeLessThan(order.indexOf("pedidos"));
  });

  it("handles bridge tables referencing two parents", () => {
    const s = schema(["inscripciones", "estudiantes", "cursos"], [
      { fromTable: "inscripciones", fromColumn: "estudiante_id", toTable: "estudiantes", toColumn: "id" },
      { fromTable: "inscripciones", fromColumn: "curso_id", toTable: "cursos", toColumn: "id" },
    ]);
    const order = topologicalTableOrder(s);
    expect(order.indexOf("estudiantes")).toBeLessThan(order.indexOf("inscripciones"));
    expect(order.indexOf("cursos")).toBeLessThan(order.indexOf("inscripciones"));
  });

  it("throws on cyclic foreign keys", () => {
    const s = schema(["a", "b"], [
      { fromTable: "a", fromColumn: "b_id", toTable: "b", toColumn: "id" },
      { fromTable: "b", fromColumn: "a_id", toTable: "a", toColumn: "id" },
    ]);
    expect(() => topologicalTableOrder(s)).toThrow(/Cyclic foreign key/);
  });

  it("ignores relations pointing to unknown tables", () => {
    const s = schema(["clientes"], [
      { fromTable: "pedidos", fromColumn: "cliente_id", toTable: "clientes", toColumn: "id" },
    ]);
    expect(topologicalTableOrder(s)).toEqual(["clientes"]);
  });
});
