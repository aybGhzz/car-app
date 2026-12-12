// Papers: plate, insurance, the annual visite technique and the vignette (each with a ring counting down to the due date),
// then the documents the user added. Every document can carry fields the user added and up to 2 photos.
import { useState, type ReactNode } from 'react';
import { Linking, Text, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Ring } from '../components/Ring';
import { Screen } from '../components/Screen';
import { BackHeader } from '../components/BackHeader';
import { Button, Card, Pill, PressableScale, T } from '../components/ui';
import { dueStatus, fuelLabel, newId, papersOf, updatePapers, useVehicle, vehicleName, vignetteEnd, type DocField, type Due } from '../lib/garage';
import { DocPhotos } from '../components/DocPhotos';
import { AddButton, DocFields, cleanFields } from '../components/DocFields';
import { Sheet } from '../components/Sheet';
import { router } from 'expo-router';
import { VehicleSwitcher } from '../components/VehicleSwitcher';
import { fmtDate, t, useLang } from '../lib/i18n';
import { C, KIND_COLOR } from '../lib/theme';

const fmtD = (d: string) => (d ? fmtDate(new Date(d + 'T12:00:00').getTime()) : '');
const Row = ({ k, v }: { k: string; v: ReactNode }) => (
  <View className="flex-row justify-between border-b border-line/60 py-2.5">
    <T className="text-sm text-muted">{k}</T>
    {typeof v === 'string' || v == null ? <Text className="ml-4 flex-shrink text-right text-sm font-semibold text-text">{v || t('not set')}</Text> : v}
  </View>
);

function DueRing({ due, period }: { due: Due; period: number }) {
  const days = due.days ?? 0;
  return <Ring frac={due.days == null ? 0 : days / period} color={KIND_COLOR[due.kind]} label={due.days == null ? '—' : String(Math.max(0, days))} sub={t('days left')} />;
}

export default function Car() {
  useLang();
  const o = useVehicle();
  const ins = dueStatus(o.insExpiry, 30), vt = dueStatus(o.vtNext, 45);
  const P = papersOf(o), vg = P.vignette, vgEnd = vignetteEnd(vg), vgDue = dueStatus(vgEnd, 31);
  const extra = (doc: string) => (P.extra[doc] ?? []).map(f => <Row key={f.id} k={f.label} v={f.value} />);
  const [adding, setAdding] = useState(false);
  const tel = o.insPhone.replace(/\s/g, '');
  const edit = () => router.push(`/car-edit/${o.id}`);

  return (
    <Screen title="Papers" header={<BackHeader title="Papers" onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))} />}>
      <VehicleSwitcher />
      {/* keyed by vehicle, so switching cars replays the entrance and the countdown rings */}
      <View key={o.id}>
      <Card className="items-center overflow-hidden">
        <LinearGradient colors={[C.accent + '25', 'transparent']} style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 120 }} />
        {o.plate ? (
          <View className="flex-row items-stretch overflow-hidden rounded-xl border-2 border-[#111] bg-white">
            <View className="items-center justify-center bg-[#c1272d] px-2"><Text className="text-[10px] font-extrabold text-white">MA</Text></View>
            <Text style={{ fontFamily: 'monospace', letterSpacing: 2 }} className="px-4 py-2 text-2xl font-extrabold text-[#111]">{o.plate}</Text>
          </View>
        ) : (
          <PressableScale onPress={edit} className="rounded-xl border-2 border-dashed border-muted px-5 py-2.5">
            <T className="text-base font-bold text-muted">+ Add the plate number</T>
          </PressableScale>
        )}
        <Text className="mt-3 text-lg font-bold text-text">{vehicleName(o)}{o.year ? ' · ' + o.year : ''}</Text>
        <View className="mt-2 flex-row flex-wrap justify-center gap-1.5">
          {[[o.engine, t(fuelLabel(o.fuel))].filter(Boolean).join(' '), o.gearbox, o.note].filter(Boolean).map(x => (
            <View key={x} className="rounded-full border border-line bg-panel2 px-2.5 py-1"><Text className="text-xs font-semibold text-text">{t(x)}</Text></View>
          ))}
        </View>
        <Text className="mt-2 text-xs text-muted">VIN {o.vin || t('not set')}</Text>
      </Card>

      <Card index={1} className="mt-3">
        <View className="flex-row items-center">
          <View className="flex-1">
            <View className="mb-1 flex-row items-center"><Ionicons name="shield-checkmark" size={18} color={C.accent} /><T className="ml-2 text-lg font-bold">Insurance</T></View>
            <Pill kind={ins.kind} text={ins.text} />
          </View>
          <DueRing due={ins} period={365} />
        </View>
        <View className="mt-2">
          <Row k="Company" v={o.insCompany} />
          <Row k="Policy number" v={o.policy} />
          <Row k="Valid from" v={fmtD(o.insStart)} />
          <Row k="Expiry date" v={fmtD(o.insExpiry)} />
          {extra('insurance')}
        </View>
        <DocPhotos doc="insurance" title={t('Insurance')} />
        {o.insPhone ? <Button kind="primary" icon="📞" title="Call roadside assistance" className="mt-3" onPress={() => Linking.openURL('tel:' + tel)} /> : null}
      </Card>

      <Card index={2} className="mt-3">
        <View className="flex-row items-center">
          <View className="flex-1">
            <View className="mb-1 flex-row items-center"><Ionicons name="clipboard" size={18} color={C.accent} /><T className="ml-2 text-lg font-bold">Visite technique annuelle</T></View>
            <Pill kind={vt.kind} text={vt.text} />
          </View>
          <DueRing due={vt} period={365} />
        </View>
        <View className="mt-2">
          <Row k="Last inspection" v={fmtD(o.vtLast)} />
          <Row k="Result" v={<Pill kind={o.vtResult === 'Favorable' ? 'ok' : o.vtResult === 'Contre-visite' ? 'warn' : 'bad'} text={o.vtResult} />} />
          <Row k="Next inspection due" v={fmtD(o.vtNext)} />
          <Row k="Inspection centre" v={o.vtCenter} />
          {extra('vt')}
        </View>
        <DocPhotos doc="vt" title={t('Visite technique')} />
      </Card>

      <Card index={3} className="mt-3">
        <View className="flex-row items-center">
          <View className="flex-1">
            <View className="mb-1 flex-row items-center"><Ionicons name="ribbon" size={18} color={C.accent} /><T className="ml-2 text-lg font-bold">Yearly tax (vignette)</T></View>
            <Pill kind={vgDue.kind} text={vgDue.text} />
          </View>
          <DueRing due={vgDue} period={365} />
        </View>
        <View className="mt-2">
          <Row k="Year" v={vg.year} />
          <Row k="Amount" v={vg.amount ? `${vg.amount} MAD` : ''} />
          <Row k="Paid on" v={fmtD(vg.paidOn)} />
          <Row k="Valid until" v={fmtD(vgEnd)} />
          <Row k="Receipt number" v={vg.receipt} />
          {extra('vignette')}
        </View>
        <DocPhotos doc="vignette" title={t('Yearly tax (vignette)')} />
      </Card>

      {P.docs.map((d, i) => (
        <Card key={d.id} index={4 + i} className="mt-3">
          <PressableScale onPress={edit} haptic={false} className="mb-1 flex-row items-center">
            <Ionicons name="document-text" size={18} color={C.accent} /><Text className="ml-2 flex-1 text-lg font-bold text-text">{d.name}</Text>
            <Ionicons name="create-outline" size={20} color={C.muted} />
          </PressableScale>
          {d.fields.length ? d.fields.map(f => <Row key={f.id} k={f.label} v={f.value} />) : <T className="py-2 text-sm text-muted">No fields yet. Tap Edit details to add some.</T>}
          <DocPhotos doc={d.id} title={d.name} />
        </Card>
      ))}

      <View className="mt-3"><AddButton big title="Add document" onPress={() => setAdding(true)} /></View>

      <Button title="Edit details" icon="✎" className="mt-4" onPress={edit} />
      </View>

      <NewDoc open={adding} onClose={() => setAdding(false)} car={o.id} />
    </Screen>
  );
}

// "Add document": a name and the fields the user wants. Photos are added on the document's card once it exists.
function NewDoc({ open, onClose, car }: { open: boolean; onClose: () => void; car: string }) {
  const [name, setName] = useState('');
  const [fields, setFields] = useState<DocField[]>(() => [{ id: newId(), label: '', value: '' }]);
  const [err, setErr] = useState('');
  const close = () => { setName(''); setFields([{ id: newId(), label: '', value: '' }]); setErr(''); onClose(); };
  function save() {
    if (!name.trim()) return setErr(t('Give the document a name.'));
    updatePapers(car, p => ({ ...p, docs: [...p.docs, { id: newId(), name: name.trim(), fields: cleanFields(fields) }] }));
    close();
  }
  return (
    <Sheet open={open} onClose={close} title="New document">
      <T className="mb-1 text-xs text-muted">Document name</T>
      <TextInput value={name} onChangeText={setName} placeholder={t('e.g. Carte grise')} placeholderTextColor={C.muted}
        className="mb-2 rounded-2xl border border-line bg-panel2 px-4 py-3 text-base text-text" />
      <T className="mb-3 text-xs text-muted">Add the fields you need. Each field has a name and a value.</T>
      <DocFields fields={fields} onChange={setFields} />
      {err ? <Text className="mt-2 text-center text-warn">{err}</Text> : null}
      <Button kind="primary" title="Save the document" className="mt-3" onPress={save} />
      <Button title="Cancel" className="mt-2" onPress={close} />
    </Sheet>
  );
}
