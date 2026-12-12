// Fields the user adds to a document: each one has a name and a value, and can be removed.
import { TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { newId, type DocField } from '../lib/garage';
import { t } from '../lib/i18n';
import { C } from '../lib/theme';
import { PressableScale, T } from './ui';

export function DocFields({ fields, onChange }: { fields: DocField[]; onChange: (f: DocField[]) => void }) {
  const set = (id: string, p: Partial<DocField>) => onChange(fields.map(f => (f.id === id ? { ...f, ...p } : f)));
  return (
    <View>
      {fields.map(f => (
        <View key={f.id} className="mb-3">
          <View className="mb-1 flex-row items-center">
            <TextInput value={f.label} onChangeText={label => set(f.id, { label })} placeholder={t('Field name')} placeholderTextColor={C.muted}
              className="flex-1 py-0.5 text-xs font-semibold text-muted" />
            <PressableScale onPress={() => onChange(fields.filter(x => x.id !== f.id))} accessibilityLabel={t('Remove the field')} className="pl-3">
              <Ionicons name="close-circle" size={18} color={C.muted} />
            </PressableScale>
          </View>
          <TextInput value={f.value} onChangeText={value => set(f.id, { value })} placeholder={t('Value')} placeholderTextColor={C.muted}
            className="rounded-2xl border border-line bg-panel2 px-4 py-3 text-base text-text" />
        </View>
      ))}
      <AddButton title="Add a field" onPress={() => onChange([...fields, { id: newId(), label: '', value: '' }])} />
    </View>
  );
}

export function AddButton({ title, onPress, big }: { title: string; onPress: () => void; big?: boolean }) {
  return (
    <PressableScale onPress={onPress}
      className={`flex-row items-center justify-center border border-dashed border-accent/60 ${big ? 'rounded-2xl bg-accent/5 py-3.5' : 'mb-1 rounded-2xl py-2.5'}`}>
      <Ionicons name="add" size={big ? 20 : 18} color={C.accent} /><T className={`ml-1 font-semibold text-accent ${big ? 'text-base' : 'text-sm'}`}>{title}</T>
    </PressableScale>
  );
}

// Fields with neither a name nor a value are dropped when saving; a value without a name gets a generic name.
export const cleanFields = (fields: DocField[]) =>
  fields.filter(f => f.label.trim() || f.value.trim()).map(f => ({ ...f, label: f.label.trim() || t('Field'), value: f.value.trim() }));
