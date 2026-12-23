"use client";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { MapyPoint } from "@/domain/mapy";

/**
 * Pannable, zoomable map of a measured route. Tiles come through our server
 * (/api/maps/tile) with a short-lived signed token, so the Mapy.com key stays
 * on the server. Leaflet is loaded only when the map is opened.
 */
export function RouteMap({
  points,
  line,
  tiles,
  stops,
}: {
  points: MapyPoint[];
  line: [number, number][];
  tiles: { exp: number; sig: string };
  /** How many of `points` after the origin are stops (the rest is the return). */
  stops: number;
}) {
  const element = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let map: import("leaflet").Map | null = null;
    let cancelled = false;
    void import("leaflet")
      .then((L) => {
        if (cancelled || !element.current) return;
        map = L.map(element.current, { zoomControl: true });
        L.tileLayer(
          `/api/maps/tile/{z}/{x}/{y}?exp=${tiles.exp}&sig=${encodeURIComponent(tiles.sig)}`,
          {
            minZoom: 5,
            maxZoom: 19,
            attribution:
              '<a href="https://api.mapy.com/copyright" target="_blank" rel="noopener noreferrer">&copy; Seznam.cz a.s. a další</a>',
          },
        ).addTo(map);
        map.attributionControl.setPrefix(false);
        const Logo = L.Control.extend({
          onAdd: () => {
            const link = L.DomUtil.create("a", "route-map-logo");
            link.href = "https://mapy.com/";
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.innerHTML =
              '<img src="https://api.mapy.com/img/api/logo.svg" alt="Mapy.com" height="30">';
            return link;
          },
        });
        new Logo({ position: "bottomleft" }).addTo(map);
        const latLngs = line.map(
          ([lon, lat]) => [lat, lon] as [number, number],
        );
        if (latLngs.length > 1)
          L.polyline(latLngs, { color: "#ff692e", weight: 5 }).addTo(map);
        points.forEach((point, index) => {
          if (index > stops) return;
          L.marker([point.lat, point.lon], {
            title: point.label,
            alt: index === 0 ? "Výjezd" : `Zastávka ${index}`,
            icon: L.divIcon({
              className: "",
              html: `<span class="delivery-mapy-badge${index === 0 ? " is-origin" : ""}">${index === 0 ? "S" : index}</span>`,
              iconSize: [26, 26],
              iconAnchor: [13, 13],
            }),
          })
            .bindTooltip(point.label)
            .addTo(map!);
        });
        const bounds = L.latLngBounds(
          (latLngs.length
            ? latLngs
            : points.map((point) => [point.lat, point.lon])) as [
            number,
            number,
          ][],
        );
        map.fitBounds(bounds, { padding: [24, 24], maxZoom: 15 });
      })
      .catch(() => setFailed(true));
    return () => {
      cancelled = true;
      map?.remove();
    };
  }, [points, line, tiles, stops]);
  return failed ? (
    <p className="delivery-muted">Mapu se nepodařilo načíst.</p>
  ) : (
    <div
      ref={element}
      className="route-map"
      role="region"
      aria-label="Interaktivní mapa trasy"
    />
  );
}
