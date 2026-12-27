import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";

export type SelectOption = { label: string; value: string };

export function AcademicSelect({
  label,
  value,
  options,
  onChange,
  placeholder = "Select",
  disabled = false,
}: {
  label: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value);

  return (
    <View style={selectStyles.container}>
      <Text style={selectStyles.label}>{label}</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open, disabled }}
        disabled={disabled}
        onPress={() => setOpen((current) => !current)}
        style={[selectStyles.trigger, disabled && selectStyles.disabled]}
      >
        <Text numberOfLines={1} style={[selectStyles.value, !selected && selectStyles.placeholder]}>
          {selected?.label ?? placeholder}
        </Text>
        <MaterialCommunityIcons name={open ? "chevron-up" : "chevron-down"} size={19} color="#777872" />
      </Pressable>
      {open && !disabled && (
        <View style={selectStyles.menu}>
          <ScrollView keyboardShouldPersistTaps="handled" nestedScrollEnabled style={selectStyles.options}>
            {options.map((option, index) => {
              const active = option.value === value;
              return (
                <Pressable
                  key={`${option.value}-${index}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    onChange(option.value);
                    setOpen(false);
                  }}
                  style={[selectStyles.option, active && selectStyles.optionActive]}
                >
                  <Text style={[selectStyles.optionText, active && selectStyles.optionTextActive]}>{option.label}</Text>
                  {active && <MaterialCommunityIcons name="check" size={16} color="#0F7A35" />}
                </Pressable>
              );
            })}
            {!options.length && <Text style={selectStyles.empty}>No options available.</Text>}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

const selectStyles = StyleSheet.create({
  container: { gap: 5, minWidth: 0 },
  label: { color: "#555650", fontSize: 9, fontWeight: "800", letterSpacing: 0.45 },
  trigger: { minHeight: 40, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 10, borderRadius: 9, borderWidth: 1, borderColor: "#E8E8E3", backgroundColor: "#FFFFFF" },
  value: { flex: 1, color: "#121212", fontSize: 10, fontWeight: "700" },
  placeholder: { color: "#96978F", fontWeight: "500" },
  disabled: { opacity: 0.55 },
  menu: { overflow: "hidden", borderRadius: 9, borderWidth: 1, borderColor: "#E8E8E3", backgroundColor: "#FFFFFF" },
  options: { maxHeight: 210 },
  option: { minHeight: 38, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: "#F1F1ED" },
  optionActive: { backgroundColor: "#E7F4EC" },
  optionText: { flex: 1, color: "#4B5563", fontSize: 10 },
  optionTextActive: { color: "#0F7A35", fontWeight: "800" },
  empty: { padding: 10, color: "#777872", fontSize: 10 },
});
