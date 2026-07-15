import { Camera, MapView, MarkerView } from "@maplibre/maplibre-react-native";
import Constants from "expo-constants";
import * as Haptics from "expo-haptics";
import React, { useMemo } from "react";
import { Pressable, View } from "react-native";

import { congestionColorForCard, type PortCardVM } from "@/domain/transforms";
import { palette } from "@/theme/tokens";
import { useTheme } from "@/theme/ThemeProvider";

export interface RasedMapProps {
  cards: PortCardVM[];
  selectedPortCd?: string | null;
  onSelectPort: (portCd: string) => void;
}

// KSA bounds-ish center for the initial camera.
const KSA_CENTER: [number, number] = [45.0, 24.0];
const KSA_ZOOM = 4.4;

/**
 * Minimal offline style — a solid navy background with no tile source. Used
 * when EXPO_PUBLIC_RASED_MAP_STYLE_URL is not set, so the map (and its port
 * markers) still render in an internal/air-gapped deployment.
 */
const FALLBACK_STYLE = JSON.stringify({
  version: 8,
  sources: {},
  layers: [{ id: "bg", type: "background", paint: { "background-color": palette.navy } }],
});

function mapStyleSource(): string {
  const fromEnv = process.env.EXPO_PUBLIC_RASED_MAP_STYLE_URL;
  const fromExtra = (Constants.expoConfig?.extra as { mapStyleUrl?: string } | undefined)?.mapStyleUrl;
  const url = (fromEnv ?? fromExtra ?? "").trim();
  return url || FALLBACK_STYLE;
}

export function RasedMap({ cards, selectedPortCd, onSelectPort }: RasedMapProps) {
  const theme = useTheme();
  const styleSource = useMemo(mapStyleSource, []);
  const markers = useMemo(() => cards.filter((c) => c.latitude && c.longitude), [cards]);

  return (
    <MapView
      style={{ flex: 1 }}
      mapStyle={styleSource}
      logoEnabled={false}
      attributionEnabled={false}
      compassEnabled={false}
    >
      <Camera defaultSettings={{ centerCoordinate: KSA_CENTER, zoomLevel: KSA_ZOOM }} />
      {markers.map((card) => {
        const cc = congestionColorForCard(card);
        const selected = card.portCd === selectedPortCd;
        const color = cc?.bg ?? theme.colors.muted;
        return (
          <MarkerView key={card.portCd} coordinate={[card.longitude, card.latitude]} anchor={{ x: 0.5, y: 0.5 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={card.nameEn}
              hitSlop={10}
              onPress={() => {
                void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                onSelectPort(card.portCd);
              }}
            >
              <View
                style={{
                  width: selected ? 22 : 16,
                  height: selected ? 22 : 16,
                  borderRadius: selected ? 11 : 8,
                  backgroundColor: color,
                  borderWidth: selected ? 3 : 2,
                  borderColor: "#ffffff",
                  opacity: card.hasData ? 1 : 0.5,
                }}
              />
            </Pressable>
          </MarkerView>
        );
      })}
    </MapView>
  );
}
