"use client";

import { useRef } from "react";
import { MYSQL_DEMO, POSTGRES_DEMO } from "@/lib/demos";

interface EditorProps {
  sql: string;
  onSqlChange: (sql: string) => void;
  fileName: string | null;
  onLoadFile: (name: string) => void;
}

export function Editor({ sql, onSqlChange, fileName, onLoadFile }: EditorProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  async function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    onSqlChange(text);
    onLoadFile(file.name);
  }

  return (
    <section aria-label="Entrada de script SQL" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept=".sql,.txt"
          className="hidden"
          onChange={handleFile}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="h-11 rounded-full bg-ink px-5 text-sm font-medium text-white transition-colors hover:bg-border-soft hover:text-ink"
        >
          Cargar archivo .sql
        </button>
        <button
          type="button"
          onClick={() => onSqlChange(MYSQL_DEMO)}
          className="h-11 rounded-full border border-hairline px-5 text-sm font-medium text-ink transition-colors hover:bg-surface-soft"
        >
          Demo MySQL (con errores)
        </button>
        <button
          type="button"
          onClick={() => onSqlChange(POSTGRES_DEMO)}
          className="h-11 rounded-full border border-hairline px-5 text-sm font-medium text-ink transition-colors hover:bg-surface-soft"
        >
          Demo PostgreSQL (con errores)
        </button>
        {fileName && (
          <span className="ml-1 rounded-full bg-surface-soft px-3 py-1 text-xs text-muted">
            {fileName}
          </span>
        )}
      </div>

      <textarea
        value={sql}
        onChange={(e) => onSqlChange(e.target.value)}
        spellCheck={false}
        aria-label="Editor de script SQL"
        placeholder="Pega aquí tu script SQL (MySQL o PostgreSQL) o cárgalo desde un archivo…"
        className="h-72 w-full resize-y rounded-xl border border-hairline bg-white p-4 font-mono text-sm leading-relaxed text-ink placeholder:text-muted-light focus:outline-none"
      />
    </section>
  );
}
