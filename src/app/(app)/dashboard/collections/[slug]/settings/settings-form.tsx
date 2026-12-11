"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { accessToSave, ContainerAccessFields, type ContainerAccess } from "@/components/manage/container-access-fields";
import { ContainerPdfFields } from "@/components/manage/pdf-fields";
import { ContainerViewsFields } from "@/components/manage/views-fields";
import { ContainerWidthField } from "@/components/manage/width-fields";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldContent, FieldDescription, FieldGroup, FieldLabel, FieldSeparator } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { Access, PageWidth, ViewsMode } from "@/db/schema";
import { saveCollectionBlocked } from "@/lib/control-rules";
import { ENCRYPT_PASSWORD_MIN } from "@/lib/encryption-rules";
import type { PdfStyle } from "@/lib/pdf";
import { DESCRIPTION_MAX } from "@/lib/descriptions";
import { changed, useUnsavedChanges } from "@/lib/unsaved-changes";
import { deleteCollection, updateCollection } from "@/server/actions/collections";

type Initial = {
  name: string;
  description: string;
  indexAccess: Access;
  defaultAccess: Access;
  encryptNewPages: boolean;
  pagesLeaveGraph: boolean;
  showAuthors: boolean;
  showVisibility: boolean;
  views: ViewsMode;
  showViewCountries: boolean;
  pdfDownload: boolean;
  pdfStyle: PdfStyle;
  pageWidth: PageWidth;
  indexable: boolean;
  searchListed: boolean;
  featured: boolean;
  discoverable: boolean;
  rss: boolean;
};

export function CollectionSettingsForm({
  collectionId,
  slug,
  initial,
  hasPassword: initialHasPassword,
  canEncrypt: initialCanEncrypt,
  pageCount,
  encryptedPages,
  pinned,
}: {
  collectionId: string;
  slug: string;
  initial: Initial;
  hasPassword: boolean;
  /** The saved password can encrypt new pages without being typed again. */
  canEncrypt: boolean;
  pageCount: number;
  /** Titles of encrypted pages that open with the collection password. */
  encryptedPages: string[];
  /** Why the collection's page can't get stricter: its link is pinned. */
  pinned?: { reason: string; from: Access };
}) {
  const router = useRouter();
  const [s, setS] = useState(initial);
  const [access, setAccess] = useState<ContainerAccess>({
    indexAccess: initial.indexAccess,
    defaultAccess: initial.defaultAccess,
    encryptNewPages: initial.encryptNewPages,
    password: "",
    clearPassword: false,
  });
  const [hasPassword, setHasPassword] = useState(initialHasPassword);
  const [canEncrypt, setCanEncrypt] = useState(initialCanEncrypt);
  const [pending, start] = useTransition();
  const locked = access.indexAccess !== "open";
  const discoverOk = access.indexAccess === "open" && s.indexable;
  const blocked = saveCollectionBlocked(s.name, access, hasPassword, encryptedPages.length);
  const form = (settings: Initial, a: ContainerAccess, encrypt: boolean) => ({
    ...settings,
    ...accessToSave(a, encrypt),
    currentPassword: undefined,
    resetEncrypted: undefined,
  });
  // As stored, so a collection whose saved setting differs from what its password does shows it as a change to save.
  const [saved, setSaved] = useState(() => ({ ...form(s, access, canEncrypt), encryptNewPages: initial.encryptNewPages }));
  const dirty = changed(form(s, access, canEncrypt), saved);
  useUnsavedChanges(dirty);
  const set = <K extends keyof Initial>(k: K) => (v: Initial[K]) => setS((p) => ({ ...p, [k]: v }));

  function save() {
    start(async () => {
      const res = await updateCollection(collectionId, { ...s, ...accessToSave(access, canEncrypt) });
      if (!res.ok) return void toast.error(res.message);
      // A new password long enough to encrypt with gets a key pair when it's saved.
      const encrypt = access.password ? access.password.length >= ENCRYPT_PASSWORD_MIN : !access.clearPassword && canEncrypt;
      if (access.password) setHasPassword(true);
      if (access.clearPassword) setHasPassword(false);
      setCanEncrypt(encrypt);
      const next = { ...access, password: "", clearPassword: false, currentPassword: "", resetEncrypted: false };
      setAccess(next);
      setSaved(form(s, next, encrypt));
      toast.success(res.message);
      router.refresh();
    });
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Settings</CardTitle>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="c-name">Name</FieldLabel>
            <Input id="c-name" value={s.name} onChange={(e) => set("name")(e.target.value)} />
          </Field>
          <Field>
            <FieldLabel htmlFor="c-description">Description</FieldLabel>
            <Textarea
              id="c-description"
              rows={2}
              maxLength={DESCRIPTION_MAX}
              value={s.description}
              onChange={(e) => set("description")(e.target.value)}
            />
          </Field>
          <FieldSeparator />
          <ContainerAccessFields
            kind="collection"
            label={initial.name}
            containerId={collectionId}
            pageCount={pageCount}
            value={access}
            hasPassword={hasPassword}
            canEncrypt={canEncrypt}
            encryptedPages={encryptedPages}
            pinned={pinned}
            savedEncrypt={saved.encryptNewPages}
            onChange={setAccess}
          />
          <FieldSeparator />
          <Toggle
            id="c-leave-graph"
            label="Take added pages out of their graph"
            description="Pages added from now on stop being shown in the graph they were published from, so this collection is where they're read, and they can be encrypted with its password. Pages already here aren't changed. Each page can be shown in its graph again from Manage."
            checked={s.pagesLeaveGraph}
            onChange={set("pagesLeaveGraph")}
          />
          <FieldSeparator />
          <Toggle id="c-authors" label="Show authors" description="Bylines on pages in this collection. Pages can override it." checked={s.showAuthors} onChange={set("showAuthors")} />
          <FieldSeparator />
          <Toggle
            id="c-visibility"
            label="Show Public and Discover labels"
            description="A label after the title of open pages saying where they're listed. Unlisted, Password and Members only labels always show."
            checked={s.showVisibility}
            onChange={set("showVisibility")}
          />
          <FieldSeparator />
          <ContainerViewsFields
            kind="collection"
            views={s.views}
            countries={s.showViewCountries}
            onChange={(v) => setS((p) => ({ ...p, views: v.views, showViewCountries: v.countries }))}
          />
          <FieldSeparator />
          <ContainerPdfFields
            kind="collection"
            enabled={s.pdfDownload}
            style={s.pdfStyle}
            onChange={(v) => setS((p) => ({ ...p, pdfDownload: v.enabled, pdfStyle: v.style }))}
          />
          <FieldSeparator />
          <ContainerWidthField kind="collection" value={s.pageWidth} onChange={set("pageWidth")} />
          <FieldSeparator />
          <Toggle
            id="c-indexable"
            label="Search engines"
            description={
              locked
                ? "Not available while the collection page is locked."
                : "Let search engines index the collection page and its open, listed pages."
            }
            checked={s.indexable && !locked}
            disabled={locked}
            onChange={set("indexable")}
          />
          <FieldSeparator />
          <Toggle
            id="c-search-listed"
            label="Listed pages in site search"
            description={
              locked
                ? "Not available while the collection page is locked."
                : "Find this collection's listed pages from roam.pub/search. Pages on Discover are always searchable."
            }
            checked={s.searchListed && !locked}
            disabled={locked}
            onChange={set("searchListed")}
          />
          <FieldSeparator />
          <Toggle
            id="c-discoverable"
            label="List this collection on Discover"
            description={discoverOk ? "Show the collection on roam.pub/discover." : "Only open, indexable collections can be listed on Discover."}
            checked={s.discoverable && discoverOk}
            disabled={!discoverOk}
            onChange={set("discoverable")}
          />
          <FieldSeparator />
          <Toggle
            id="c-featured"
            label="List new pages on Discover"
            description={
              discoverOk && access.defaultAccess === "open"
                ? "Pages added from now on start out on Discover. Existing pages keep their own setting."
                : "Only open pages in an open, indexable collection can go on Discover."
            }
            checked={s.featured && discoverOk && access.defaultAccess === "open"}
            disabled={!discoverOk || access.defaultAccess !== "open"}
            onChange={set("featured")}
          />
          <FieldSeparator />
          <Toggle
            id="c-rss"
            label="RSS feed"
            description={
              locked
                ? "Not available while the collection page is locked."
                : `Offer a feed at roam.pub/c/${slug}/feed.xml. Only open, listed pages are included.`
            }
            checked={s.rss && !locked}
            disabled={locked}
            onChange={set("rss")}
          />
        </FieldGroup>
      </CardContent>
      <CardFooter className="justify-between">
        <Button
          variant="ghost"
          className="text-destructive"
          disabled={pending}
          onClick={() => {
            if (!confirm("Delete this collection? Its page links stop working. The pages stay published in their graphs.")) return;
            start(async () => {
              const res = await deleteCollection(collectionId);
              if (!res.ok) return void toast.error(res.message);
              router.push("/dashboard");
            });
          }}
        >
          Delete collection
        </Button>
        <div className="flex items-center gap-3">
          {blocked && <p className="text-xs text-destructive">{blocked}</p>}
          {!blocked && dirty && !pending && <p className="text-xs text-muted-foreground">Unsaved changes</p>}
          <Button onClick={save} disabled={pending || !dirty || !!blocked}>
            {pending ? "Saving…" : "Save"}
          </Button>
        </div>
      </CardFooter>
    </Card>
  );
}

function Toggle({
  id,
  label,
  description,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <Field orientation="horizontal" data-disabled={disabled}>
      <FieldContent>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <FieldDescription>{description}</FieldDescription>
      </FieldContent>
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={(v) => onChange(v)} />
    </Field>
  );
}
