export const pageSizes = [10, 50, 100] as const;
export type PageSize = (typeof pageSizes)[number];

export const pageSizeFor = (value: number): PageSize => pageSizes.find((n) => n === value) ?? 10;

export function paginate<T>(rows: T[], size: PageSize, requested: number) {
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Math.min(pages, Math.max(1, requested));
  const start = (page - 1) * size;
  const end = Math.min(start + size, rows.length);
  return { page, pages, first: rows.length ? start + 1 : 0, end, rows: rows.slice(start, end) };
}
