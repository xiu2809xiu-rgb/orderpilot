import {
  SPARK_PAGES,
  SPARK_RECORDS,
  type Permission,
  type SparkPageName,
  type SparkPlace,
  type SparkPlaceName,
} from "@orderpilot/shared";
import { UPLOAD_PATH } from "@/app/shell/demoParts";
import type { Translate } from "@/lib/translate";

// The app's own address and words for each place Spark may offer (ADR 0108).
// The server names a place from a closed list; only this file turns a name
// into an address. A test holds it to the app's routes and menu.

export const PAGE_ADDRESSES: Readonly<Record<SparkPageName, string>> = {
  home: "/",
  tasks: "/workflows",
  orders: "/orders",
  upload: UPLOAD_PATH,
  documents: "/documents",
  exceptions: "/exceptions?state=OPEN",
  customers: "/master-data/customers",
  vendors: "/master-data/vendors",
  items: "/master-data/items",
  measures: "/insights",
  users: "/governance?tab=users",
  roles: "/governance?tab=matrix",
  audit: "/audit",
  monitoring: "/monitoring",
  connectors: "/connectors",
  settings: "/settings",
};

const isPage = (name: SparkPlaceName): name is SparkPageName =>
  Object.hasOwn(SPARK_PAGES, name);

/** The review page of one upload, at a page of it when one is named. */
export function documentAddress(id: string, page: number | undefined): string {
  const at = page === undefined ? "" : `&page=${String(page)}`;
  return `${UPLOAD_PATH}?document=${encodeURIComponent(id)}${at}`;
}

export const orderAddress = (no: string): string =>
  `/orders/${encodeURIComponent(no)}`;

export const itemAddress = (no: string): string =>
  `${PAGE_ADDRESSES.items}/${encodeURIComponent(no)}`;

/** The address of a place. The contract gives every record its id. */
export function placeAddress({
  place,
  id = "",
  tab,
  page,
}: SparkPlace): string {
  if (isPage(place)) return PAGE_ADDRESSES[place];
  switch (place) {
    case "order":
      return `${orderAddress(id)}${tab === undefined ? "" : `?tab=${tab}`}`;
    case "item":
      return itemAddress(id);
    case "customer":
    case "vendor":
      return `${PAGE_ADDRESSES[`${place}s`]}/${encodeURIComponent(id)}`;
    case "document":
      return documentAddress(id, page);
  }
}

export const placePermission = (name: SparkPlaceName): Permission | null =>
  isPage(name) ? SPARK_PAGES[name] : SPARK_RECORDS[name];

/** The upload page is a demo part, so a session may hold the permission and not have it. */
export const onUploadPage = (name: SparkPlaceName): boolean =>
  name === "upload" || name === "document";

/** What a place is called, as the menu and the page itself call it. */
export function placeWords(t: Translate, place: SparkPlace): string {
  const { place: name, id, tab, page } = place;
  if (isPage(name)) {
    return t("opens.what.page", { name: t(`opens.page.${name}`) });
  }
  if (name === "document") {
    return page === undefined
      ? t("opens.what.document", { name: place.name })
      : t("opens.what.documentPage", { name: place.name, page });
  }
  if (tab === undefined) return t(`opens.what.${name}`, { id });
  return t("opens.what.orderTab", { id, tab: t(`opens.tab.${tab}`) });
}
