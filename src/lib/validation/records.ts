export const MIN_RECORDS_PER_TABLE = 1;
export const MAX_RECORDS_PER_TABLE = 50;

export function validateRecordCount(value: number): string | null {
  if (!Number.isInteger(value)) {
    return "Records per table must be an integer.";
  }
  if (value < MIN_RECORDS_PER_TABLE || value > MAX_RECORDS_PER_TABLE) {
    return `Records per table must be between ${MIN_RECORDS_PER_TABLE} and ${MAX_RECORDS_PER_TABLE}.`;
  }
  return null;
}
