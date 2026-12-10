"use client";

import { useRef } from "react";
import { MYSQL_DEMO, POSTGRES_DEMO } from "@/lib/demos";

interface EditorProps {
  sql: string;
  onSqlChange: (sql: string) => void;
  fileName: string | null;
  onLoadFile: (name: string) => void;
  readOnly: boolean;
  compact: boolean;
  onExpand: () => void;
}

export function Editor({ sql, onSqlChange, fileName, onLoadFile, readOnly, compact, onExpand }: EditorProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const lineCount = sql.length > 0 ? sql.split("\n").length : 0;

  async function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    onSqlChange(text);
    onLoadFile(file.name);
  }

  return (
    <section
      aria-label="Preparar el script SQL"
      className="flex flex-col rounded-2xl border border-hairline bg-white"
    >
      <div className="flex flex-wrap items-center gap-2 p-4 pb-3">
        <span className="mr-1 font-mono text-xs text-muted-light">1</span>
        <span className="text-sm font-medium text-ink">Script SQL</span>
        <input ref={fileInputRef} type="file" accept=".sql,.txt" className="hidden" onChange={handleFile} />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={readOnly}
          className="h-9 rounded-full border border-hairline px-4 text-xs font-medium text-ink transition-colors hover:bg-surface-soft disabled:opacity-50"
        >
          Cargar archivo .sql
        </button>
        <span className="text-xs text-muted-light">o prueba una demo:</span>
        <button
          type="button"
          title="Script MySQL con 3 errores intencionales para demostrar la autocorrección"
          onClick={() => onSqlChange(MYSQL_DEMO)}
          disabled={readOnly}
          className="h-8 rounded-full border border-hairline px-3 text-xs text-muted transition-colors hover:bg-surface-soft hover:text-ink disabled:opacity-50"
        >
          MySQL
        </button>
        <button
          type="button"
          title="Script PostgreSQL con 3 errores intencionales para demostrar la autocorrección"
          onClick={() => onSqlChange(POSTGRES_DEMO)}
          disabled={readOnly}
          className="h-8 rounded-full border border-hairline px-3 text-xs text-muted transition-colors hover:bg-surface-soft hover:text-ink disabled:opacity-50"
        >
          PostgreSQL
        </button>
      </div>

      <div className={`px-4 transition-all ${compact ? "pb-4" : "pb-0"}`}>
        <textarea
          value={sql}
          readOnly={readOnly}
          onChange={(e) => onSqlChange(e.target.value)}
          spellCheck={false}
          aria-label="Editor de script SQL"
          placeholder="Pega aquí tu script SQL (MySQL o PostgreSQL) o cárgalo desde un archivo…"
          className={[
            "w-full rounded-xl border border-hairline bg-white p-4 font-mono text-sm leading-relaxed text-ink placeholder:text-muted-light",
            compact
              ? "h-24 resize-none overflow-hidden [mask-image:linear-gradient(to_bottom,#000_75%,transparent)]"
              : "h-72 resize-y",
            readOnly ? "opacity-70" : "",
          ].join(" ")}
        />
        {!compact && (
          <p className="flex flex-wrap items-center gap-3 py-2 text-xs text-muted-light">
            {fileName ? <span>Archivo: {fileName}</span> : null}
            <span>{lineCount} líneas</span>
            {sql.length > 0 && <span>{Math.max(1, Math.round(sql.length / 1024))} KB</span>}
            {sql.length > 0 && (
              <button
                type="button"
                onClick={() => onSqlChange("")}
                disabled={readOnly}
                className="underline decoration-hairline underline-offset-2 hover:text-ink"
              >
                Limpiar
              </button>
            )}
          </p>
        )}
      </div>

      {compact && (
        <button
          type="button"
          onClick={onExpand}
          className="border-t border-hairline py-2 text-xs text-muted transition-colors hover:text-ink"
        >
          Expandir editor
        </button>
      )}
    </section>
  );
}
