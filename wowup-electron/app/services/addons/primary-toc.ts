import { orderBy } from "lodash";
import { Toc } from "wowup-lib-core";

/** The toc to read an addon's provider ids from: one carrying a WoWInterface id most likely carries the others too */
export function findPrimaryToc(tocs: Toc[]): Toc | undefined {
  return orderBy(tocs, ["wowInterfaceId", "loadOnDemand"], ["desc", "asc"])[0];
}
