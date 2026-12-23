import { readRegisterPages } from "./register-pages";

export async function readSalesRegister<T extends { id: string }>(
  page: (start: number, end: number) => PromiseLike<{ data: T[] | null; count: number | null; error: unknown }>,
) {
  return readRegisterPages("Sales register", page);
}
