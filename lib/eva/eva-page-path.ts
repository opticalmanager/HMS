/** EVA's own page. A patient's forms are open there as tabs. */
export const EVA_PAGE_PATH = "/dashboard/copilot";

export const isEvaPagePath = (pathname: string | null | undefined): boolean =>
  pathname === EVA_PAGE_PATH || Boolean(pathname?.startsWith(`${EVA_PAGE_PATH}/`));
