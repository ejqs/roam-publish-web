import { beforeEach, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { PublicationView } from "@/components/publication-view";
import { db } from "@/db";
import { collection, collectionEntry, graph, publication } from "@/db/schema";
import { addEntry } from "@/lib/collections";
import { pageWidthOf } from "@/lib/page-width";
import { updateCollection } from "@/server/actions/collections";
import { updateGraphDisplay } from "@/server/actions/dashboard";
import { updateEntry, updateGraphPlace } from "@/server/actions/places";
import { resetDb } from "../helpers/db";
import { actAs, makeCollection, makeGraph, makePublication, makeUser } from "../helpers/factories";
import { readGraphPage } from "../helpers/read-page";
import { findElements } from "../helpers/render";

beforeEach(resetDb);

const display = {
  showAuthors: false,
  views: "show" as const,
  showViewCountries: true,
  showOwner: true,
  rss: false,
  newPagesInGraph: true,
  defaultCollections: [],
};

async function widthShown(graphName: string, uid: string) {
  const [view] = findElements(await readGraphPage(graphName, uid), PublicationView);
  return view.props.width;
}

test("a page follows its graph's width until it sets its own", async () => {
  const owner = await makeUser();
  const g = await makeGraph(owner.id);
  const pub = await makePublication(g.id, owner.id, { visibility: "public" });
  actAs(owner);

  expect(await widthShown(g.name, pub.rootUid)).toBe("standard");

  expect((await updateGraphDisplay(g.id, { ...display, pageWidth: "wide" }))?.ok).toBe(true);
  expect((await db.query.graph.findFirst({ where: eq(graph.id, g.id) }))?.pageWidth).toBe("wide");
  expect(await widthShown(g.name, pub.rootUid)).toBe("wide");

  expect((await updateGraphPlace(pub.id, { pageWidth: "full" })).ok).toBe(true);
  expect((await db.query.publication.findFirst({ where: eq(publication.id, pub.id) }))?.pageWidth).toBe("full");
  expect(await widthShown(g.name, pub.rootUid)).toBe("full");

  expect((await updateGraphPlace(pub.id, { pageWidth: "inherit" })).ok).toBe(true);
  expect(await widthShown(g.name, pub.rootUid)).toBe("wide");
});

test("saving the graph's display without a width keeps it", async () => {
  const owner = await makeUser();
  const g = await makeGraph(owner.id, { pageWidth: "full" });
  actAs(owner);
  expect((await updateGraphDisplay(g.id, display))?.ok).toBe(true);
  expect((await db.query.graph.findFirst({ where: eq(graph.id, g.id) }))?.pageWidth).toBe("full");
});

test("a collection entry has its own width, defaulting to the collection's", async () => {
  const owner = await makeUser();
  const g = await makeGraph(owner.id);
  const pub = await makePublication(g.id, owner.id);
  const c = await makeCollection(owner.id);
  const entry = (await addEntry(c.id, pub.id, owner.id))!;
  actAs(owner);

  const res = await updateCollection(c.id, {
    name: c.name,
    description: "",
    indexAccess: "open",
    defaultAccess: "open",
    showAuthors: true,
    views: "show",
    showViewCountries: true,
    pageWidth: "wide",
    indexable: true,
    searchListed: true,
    featured: false,
    discoverable: false,
    rss: false,
    password: "",
    clearPassword: false,
  });
  expect(res.ok).toBe(true);
  const cRow = (await db.query.collection.findFirst({ where: eq(collection.id, c.id) }))!;
  const entryId = entry.id;
  let eRow = (await db.query.collectionEntry.findFirst({ where: eq(collectionEntry.id, entryId) }))!;
  expect(pageWidthOf(cRow, eRow)).toBe("wide");

  expect((await updateEntry(entryId, { pageWidth: "standard" })).ok).toBe(true);
  eRow = (await db.query.collectionEntry.findFirst({ where: eq(collectionEntry.id, entryId) }))!;
  expect(pageWidthOf(cRow, eRow)).toBe("standard");
});

test("an unknown width is refused", async () => {
  const owner = await makeUser();
  const g = await makeGraph(owner.id);
  const pub = await makePublication(g.id, owner.id);
  actAs(owner);
  expect((await updateGraphPlace(pub.id, { pageWidth: "huge" as never })).ok).toBe(false);
});
