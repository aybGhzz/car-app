// Up to 2 photos under a document card: thumbnails, an "Add a photo" tile, a sheet to take or pick one, and a
// full-screen viewer (swipe between photos, pinch or double-tap to zoom, delete).
import { useState } from 'react';
import { ActivityIndicator, Image, Modal, Text, View, useWindowDimensions } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { GestureDetector, GestureHandlerRootView, usePanGesture, usePinchGesture, useSimultaneousGestures, useTapGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MAX_DOC_PHOTOS, papersOf, useVehicle, type DocPhoto } from '../lib/garage';
import { addDocPhoto, removeDocPhoto, usePhotoSource } from '../lib/docPhotos';
import { t, useLang } from '../lib/i18n';
import { C } from '../lib/theme';
import { Sheet } from './Sheet';
import { Button, PressableScale, T } from './ui';

function Thumb({ ph, onPress }: { ph: DocPhoto; onPress: () => void }) {
  const src = usePhotoSource(ph);
  return (
    <PressableScale onPress={onPress} className="h-[72px] w-[104px] items-center justify-center overflow-hidden rounded-2xl border border-line bg-panel2">
      {src ? <Image source={{ uri: src }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : <ActivityIndicator color={C.muted} />}
    </PressableScale>
  );
}

export function DocPhotos({ doc, title }: { doc: string; title: string }) {
  useLang();
  const v = useVehicle();
  const photos = papersOf(v).photos[doc] ?? [];
  const [pick, setPick] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<number | null>(null);

  async function add(from: 'camera' | 'gallery') {
    setPick(false); setBusy(true); setErr('');
    try { const e = await addDocPhoto(v.id, doc, from); if (e) setErr(t(e)); }
    catch (e: any) { setErr(e?.message ?? String(e)); }
    finally { setBusy(false); }
  }

  return (
    <View className="mt-3">
      <View className="flex-row gap-2.5">
        {photos.map((ph, i) => <Thumb key={ph.id} ph={ph} onPress={() => setOpen(i)} />)}
        {photos.length < MAX_DOC_PHOTOS ? (
          <PressableScale onPress={() => setPick(true)} accessibilityLabel={t('Add a photo')}
            className="h-[72px] w-[104px] items-center justify-center rounded-2xl border border-dashed border-accent/60 bg-accent/5">
            {busy ? <ActivityIndicator color={C.accent} /> : <><Ionicons name="camera" size={22} color={C.accent} /><T className="mt-0.5 text-[11px] font-semibold text-accent">Add a photo</T></>}
          </PressableScale>
        ) : null}
      </View>
      {photos.length ? <Text className="mt-1.5 text-xs text-muted">{t('{n} of 2 photos').replace('{n}', String(photos.length))}</Text> : null}
      {err ? <Text className="mt-1 text-xs text-warn">{err}</Text> : null}

      <Sheet open={pick} onClose={() => setPick(false)} title={`${t('Add a photo')} · ${title}`}>
        <T className="mb-3 text-xs text-muted">Up to 2 photos per document. They are saved to your account and only you can see them.</T>
        <PressableScale onPress={() => add('camera')} className="mb-2.5 flex-row items-center rounded-2xl border border-line bg-panel2 p-3.5">
          <Ionicons name="camera" size={22} color={C.accent} /><T className="ml-3 text-base font-semibold">Take a photo</T>
        </PressableScale>
        <PressableScale onPress={() => add('gallery')} className="mb-2.5 flex-row items-center rounded-2xl border border-line bg-panel2 p-3.5">
          <Ionicons name="images" size={22} color={C.accent} /><T className="ml-3 text-base font-semibold">Choose from the gallery</T>
        </PressableScale>
        <Button title="Cancel" onPress={() => setPick(false)} />
      </Sheet>

      {open != null && photos.length ? (
        <Viewer title={title} photos={photos} start={Math.min(open, photos.length - 1)} onClose={() => setOpen(null)}
          onDelete={ph => { removeDocPhoto(v.id, doc, ph); if (photos.length <= 1) setOpen(null); else setOpen(0); }} />
      ) : null}
    </View>
  );
}

function Viewer({ title, photos, start, onClose, onDelete }: { title: string; photos: DocPhoto[]; start: number; onClose: () => void; onDelete: (p: DocPhoto) => void }) {
  const [i, setI] = useState(start);
  const ph = photos[Math.min(i, photos.length - 1)];
  const src = usePhotoSource(ph);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const scale = useSharedValue(1), base = useSharedValue(1), x = useSharedValue(0), y = useSharedValue(0), bx = useSharedValue(0), by = useSharedValue(0);
  const reset = () => { 'worklet'; scale.value = withTiming(1); base.value = 1; x.value = withTiming(0); y.value = withTiming(0); bx.value = 0; by.value = 0; };
  const go = (d: number) => setI(k => Math.max(0, Math.min(photos.length - 1, k + d)));

  const pinch = usePinchGesture({
    onUpdate: e => { 'worklet'; scale.value = Math.max(1, Math.min(5, base.value * e.scale)); },
    onDeactivate: () => { 'worklet'; base.value = scale.value; if (scale.value <= 1.02) reset(); },
  });
  // zoomed in: move the photo; not zoomed: swipe sideways to the other photo
  const pan = usePanGesture({
    onUpdate: e => { 'worklet'; if (scale.value > 1) { x.value = bx.value + e.translationX; y.value = by.value + e.translationY; } else x.value = e.translationX * 0.5; },
    onDeactivate: e => {
      'worklet';
      if (scale.value > 1) { bx.value = x.value; by.value = y.value; return; }
      x.value = withTiming(0);
      if (Math.abs(e.translationX) > width * 0.2) scheduleOnRN(go, e.translationX < 0 ? 1 : -1);
    },
  });
  const dbl = useTapGesture({ numberOfTaps: 2, onDeactivate: () => { 'worklet'; if (scale.value > 1) reset(); else { scale.value = withTiming(2.5); base.value = 2.5; } } });
  const gesture = useSimultaneousGestures(pinch, pan, dbl);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }, { translateY: y.value }, { scale: scale.value }] }));

  return (
    <Modal visible animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: '#0b0e13' }}>
        <View className="flex-row items-center justify-between px-4" style={{ paddingTop: insets.top + 10, paddingBottom: 10 }}>
          <PressableScale onPress={onClose} accessibilityLabel={t('Close')}><Ionicons name="close" size={28} color="#fff" /></PressableScale>
          <Text className="flex-1 px-3 text-center font-bold text-white" numberOfLines={1}>{title} · {Math.min(i, photos.length - 1) + 1} / {photos.length}</Text>
          <PressableScale onPress={() => { reset(); onDelete(ph); }} accessibilityLabel={t('Delete the photo')}><Ionicons name="trash-outline" size={24} color="#ff5a5a" /></PressableScale>
        </View>
        <GestureDetector gesture={gesture}>
          <View style={{ flex: 1, overflow: 'hidden', justifyContent: 'center' }}>
            {src ? <Animated.Image key={ph.id} source={{ uri: src }} style={[{ width: '100%', height: '100%' }, style]} resizeMode="contain" />
              : <ActivityIndicator color="#fff" />}
          </View>
        </GestureDetector>
        <Text className="text-center text-xs" style={{ color: '#8b93a3', paddingBottom: insets.bottom + 16, paddingTop: 12 }}>
          {t(photos.length > 1 ? 'Swipe for the other photo · Pinch to zoom' : 'Pinch to zoom')}
        </Text>
      </GestureHandlerRootView>
    </Modal>
  );
}
