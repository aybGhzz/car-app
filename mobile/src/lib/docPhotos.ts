// Photos of car papers, at most 2 per document. A photo is shrunk, kept on the phone, and uploaded to the account's
// private storage bucket (doc-photos/<account>/<car>/<document>/<photo>.jpg) when signed in. Other phones show it
// through a short-lived signed link.
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { MAX_DOC_PHOTOS, newId, papersOf, updatePapers, vehicleById, VEHICLES_DEFAULT, type DocPhoto, type Vehicle } from './garage';
import { kv } from './store';
import { supabase } from './supabase';
import { currentUser } from './auth';

const BUCKET = 'doc-photos';
const uid = () => { const u = currentUser(); return u?.cloud && u.id ? u.id : null; };

let fs: typeof import('expo-file-system') | null = null;
const fsys = () => (Platform.OS === 'web' ? null : (fs ??= require('expo-file-system') as typeof import('expo-file-system')));

// Returns an error message to show, or null.
export async function addDocPhoto(car: string, doc: string, from: 'camera' | 'gallery'): Promise<string | null> {
  const have = papersOf(vehicleById(car) ?? {}).photos[doc] ?? [];
  if (have.length >= MAX_DOC_PHOTOS) return 'This document already has 2 photos.';
  const perm = from === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return from === 'camera' ? 'Camera permission was refused.' : 'Photo access was refused.';
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1 };
  const res = from === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  // about 1600 px on the long side, JPEG: a few hundred KB, still readable
  const resize = (a.width ?? 0) >= (a.height ?? 0) ? { width: Math.min(1600, a.width || 1600) } : { height: Math.min(1600, a.height || 1600) };
  const small = await manipulateAsync(a.uri, [{ resize }], { compress: 0.6, format: SaveFormat.JPEG });
  const id = newId();
  let uri = small.uri;
  const f = fsys();
  if (f) { // keep a copy in the app's own folder (the picker's cache can be cleared)
    const dir = new f.Directory(f.Paths.document, 'doc-photos');
    if (!dir.exists) dir.create({ intermediates: true });
    const dest = new f.File(dir, id + '.jpg');
    new f.File(small.uri).copy(dest);
    uri = dest.uri;
  }
  updatePapers(car, p => ({ ...p, photos: { ...p.photos, [doc]: [...(p.photos[doc] ?? []), { id, uri }].slice(0, MAX_DOC_PHOTOS) } }));
  uploadPendingPhotos().catch(() => {}); // the next sync retries if this fails
  return null;
}

export async function removeDocPhoto(car: string, doc: string, photo: DocPhoto) {
  updatePapers(car, p => ({ ...p, photos: { ...p.photos, [doc]: (p.photos[doc] ?? []).filter(x => x.id !== photo.id) } }));
  try { const f = fsys(); if (f && photo.uri) { const file = new f.File(photo.uri); if (file.exists) file.delete(); } } catch {}
  if (photo.path && supabase && uid()) await supabase.storage.from(BUCKET).remove([photo.path]).catch(() => {});
}

// Photos of a document that was deleted go with it.
export async function removeDocPhotos(car: string, doc: string) {
  for (const ph of papersOf(vehicleById(car) ?? {}).photos[doc] ?? []) await removeDocPhoto(car, doc, ph);
}

async function bytesOf(uri: string): Promise<Blob | Uint8Array> {
  const f = fsys();
  return f ? new f.File(uri).bytes() : (await fetch(uri)).blob();
}

// Uploads the photos taken on this phone that are not in the account yet. Called after each photo and by the sync.
let uploading: Promise<void> | null = null;
export function uploadPendingPhotos(): Promise<void> {
  const user = uid();
  if (!supabase || !user) return Promise.resolve();
  return (uploading ??= (async () => {
    try {
      for (const v of kv.get<Vehicle[]>('vehicles', VEHICLES_DEFAULT)) for (const [doc, list] of Object.entries(papersOf(v).photos)) for (const ph of list) {
        if (ph.path || !ph.uri) continue;
        const path = `${user}/${v.id}/${doc}/${ph.id}.jpg`;
        const { error } = await supabase!.storage.from(BUCKET).upload(path, await bytesOf(ph.uri), { contentType: 'image/jpeg', upsert: true });
        if (error) throw error;
        updatePapers(v.id, p => ({ ...p, photos: { ...p.photos, [doc]: (p.photos[doc] ?? []).map(x => (x.id === ph.id ? { ...x, path } : x)) } }));
      }
    } finally { uploading = null; }
  })());
}

// What an <Image> shows: the copy on this phone when there is one, otherwise a signed link to the account's copy.
const signed = new Map<string, { url: string; until: number }>();
export function usePhotoSource(ph: DocPhoto): string | null {
  const local = (() => {
    if (!ph.uri) return null;
    if (Platform.OS === 'web') return ph.uri;
    try { return new (fsys()!.File)(ph.uri).exists ? ph.uri : null; } catch { return null; }
  })();
  const cached = ph.path ? signed.get(ph.path) : undefined;
  const [url, setUrl] = useState<string | null>(local ?? (cached && cached.until > Date.now() ? cached.url : null));
  useEffect(() => {
    if (local) { setUrl(local); return; }
    if (!ph.path || !supabase) return;
    const c = signed.get(ph.path);
    if (c && c.until > Date.now()) { setUrl(c.url); return; }
    let live = true;
    supabase.storage.from(BUCKET).createSignedUrl(ph.path, 3600).then(({ data }) => {
      if (!data?.signedUrl) return;
      signed.set(ph.path!, { url: data.signedUrl, until: Date.now() + 3500_000 });
      if (live) setUrl(data.signedUrl);
    });
    return () => { live = false; };
  }, [ph.path, local]);
  return url;
}
