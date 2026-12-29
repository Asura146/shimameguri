"use client";

import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { type ReactNode, useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { imageUrl } from "@/features/images/api";
import { useSavedImage } from "@/features/images/event-image";
import type { MapPage, Position } from "./api";
import type { PinLook } from "./pin-look";

export type ShownPin = Position & { id: string; label: string; look: PinLook; selected: boolean };

/** 指で押せる大きさ。見た目の丸は、これより小さくする。 */
const PIN_SIZE = 36;
/** 倍率は2の累乗で、0 が画像の原寸。大きな画像をスマホに収めると -4 くらいになる。 */
const ZOOM_MIN = -10;
/** マップの端からはみ出して動かせる量(縦横に対する割合)。 */
const BOUNDS_PAD = 0.05;
/** 吹き出しの中身の幅。狭いスマホでも、右上の拡大ボタンと重ならずに収まる大きさ。 */
const BALLOON_WIDTH = 216;

const pinIcon = (className: string, mark: string, square = false) =>
  L.divIcon({
    className: "flex! items-center justify-center",
    iconSize: [PIN_SIZE, PIN_SIZE],
    // className と mark は、このアプリで決めたものだけ。利用者が入力した文字は入れない。
    html: `<span class="flex size-6 items-center justify-center ${square ? "rounded-sm" : "rounded-full"} border-2 text-sm leading-none font-bold shadow-md ${className}">${mark}</span>`,
  });

/**
 * 会場マップの1ページ。ピンチで拡大縮小でき、押した位置を割合(0〜1)で伝える。
 * Leaflet は window が要るので、next/dynamic で画面側だけで読む。ページを替えるときは key を替える。
 */
export default function VenueMapView({
  eventId,
  page,
  label,
  pins,
  balloon,
  point,
  focus,
  onTap,
  onPin,
}: {
  eventId: string;
  page: MapPage;
  label: string;
  pins: ShownPin[];
  /** 選んだピンから出す吹き出し。 */
  balloon: { pinId: string; content: ReactNode } | null;
  /** これからピンを置く位置。 */
  point: Position | null;
  /** 開いたときに真ん中に出す位置。無ければ全体を出す。 */
  focus: Position | null;
  /** at は、マップの外の余白を押したら null。 */
  onTap: (at: Position | null) => void;
  onPin: (exhibitId: string) => void;
}) {
  const { imageId, width, height } = page;
  const box = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  // ほかの画面から戻ったときに、見ていた場所を出す。
  const lastView = useRef<{ center: L.LatLng; zoom: number } | null>(null);
  const saved = useSavedImage(imageId, "full");
  const [failed, setFailed] = useState(false);

  // 吹き出しの中身は React で描き、Leaflet にはこの入れ物を渡す。
  const [balloonBox] = useState(() => document.createElement("div"));
  const balloonPin = pins.find(({ id }) => id === balloon?.pinId);
  const balloonX = balloonPin?.x;
  const balloonY = balloonPin?.y;

  const tap = useEffectEvent(onTap);
  const pressPin = useEffectEvent(onPin);
  const firstFocus = useEffectEvent(() => focus);

  useEffect(() => {
    if (!box.current) return;
    // 画像の1画素を1とし、上を 0、下を -height とする座標を使う。
    const bounds = L.latLngBounds([-height, 0], [0, width]);
    const map = L.map(box.current, {
      // 吹き出しは、選んだピンに合わせて React のほうで開け閉めする。
      closePopupOnClick: false,
      crs: L.CRS.Simple,
      attributionControl: false,
      zoomControl: false,
      // 続けて押したときに、拡大と「位置を選ぶ」が重ならないようにする。
      doubleClickZoom: false,
      minZoom: ZOOM_MIN,
      zoomSnap: 0,
      zoomDelta: 0.7,
      maxBounds: bounds.pad(BOUNDS_PAD),
    });
    L.control.zoom({ position: "topright", zoomInTitle: "拡大", zoomOutTitle: "縮小" }).addTo(map);
    /** 全体が入る大きさより小さくはできないようにする。その倍率を返す。 */
    const limitZoom = () => {
      // 前の下限が残っていると、それより小さい倍率を計算できない。
      map.options.minZoom = ZOOM_MIN;
      const whole = map.getBoundsZoom(bounds);
      // 向きを変えて全体の倍率が上がったとき、動きを付けると、吹き出しの位置合わせと重なってずれる。
      if (map.getZoom() < whole) map.setZoom(whole, { animate: false });
      map.setMinZoom(whole);
      map.setMaxZoom(Math.max(whole + 1, 1));
      return whole;
    };
    const whole = limitZoom();
    const start = firstFocus();
    if (lastView.current) map.setView(lastView.current.center, lastView.current.zoom, { animate: false });
    else if (start) map.setView([-start.y * height, start.x * width], whole + 2, { animate: false });
    else map.fitBounds(bounds, { animate: false });
    map.on("resize", limitZoom);
    map.on("click", ({ latlng }) => {
      const at = { x: latlng.lng / width, y: -latlng.lat / height };
      tap(at.x >= 0 && at.x <= 1 && at.y >= 0 && at.y <= 1 ? at : null);
    });
    mapRef.current = map;
    return () => {
      lastView.current = { center: map.getCenter(), zoom: map.getZoom() };
      mapRef.current = null;
      map.remove();
    };
  }, [width, height]);

  useEffect(() => {
    // undefined は、端末に保存してあるかをまだ調べていないこと。
    if (!mapRef.current || saved === undefined) return;
    const blobUrl = saved && URL.createObjectURL(new Blob([saved.data], { type: saved.type }));
    const overlay = L.imageOverlay(blobUrl ?? imageUrl(eventId, imageId, "full"), [
      [-height, 0],
      [0, width],
    ]);
    overlay.on("load", () => setFailed(false));
    overlay.on("error", () => setFailed(true));
    overlay.addTo(mapRef.current);
    return () => {
      overlay.off();
      overlay.remove();
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    };
  }, [saved, eventId, imageId, width, height]);

  useEffect(() => {
    if (!mapRef.current) return;
    const layer = L.layerGroup().addTo(mapRef.current);
    const add = ({ x, y }: Position, options: L.MarkerOptions) =>
      L.marker([-y * height, x * width], options).addTo(layer);
    for (const { id, label: name, look, selected, ...at } of pins) {
      const marker = add(at, {
        icon: pinIcon(`${look.className} ${selected ? "border-white scale-150 ring-4 ring-primary" : "border-white"}`, look.mark, look.square),
        title: name,
        zIndexOffset: selected ? 10_000 : 0,
      });
      marker.getElement()?.setAttribute("aria-label", `${name}(${look.label})`);
      marker.on("click", () => pressPin(id));
    }
    if (point) {
      add(point, { icon: pinIcon("border-primary bg-white text-primary scale-125", "+"), interactive: false, keyboard: false, zIndexOffset: 20_000 });
    }
    return () => {
      layer.remove();
    };
  }, [pins, point, width, height]);

  const balloonOpen = balloonPin !== undefined;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !balloonOpen) return;
    // 吹き出しを全部見せるためにマップがずれるので、閉じたら元の位置に戻す。自分で動かしていたら、そのままにする。
    const center = map.getCenter();
    let moved = false;
    const onMove = () => {
      moved = true;
    };
    map.on("dragstart zoomstart", onMove);
    // 端のピンでも全部見えるところまで動かせるよう、開いている間は動かせる範囲を決めない。
    map.setMaxBounds();
    return () => {
      // 画面を離れたときは、マップが先に片付いている。
      if (mapRef.current !== map) return;
      map.off("dragstart zoomstart", onMove);
      map.setMaxBounds(L.latLngBounds([-height, 0], [0, width]).pad(BOUNDS_PAD));
      if (!moved) map.panTo(center);
    };
  }, [balloonOpen, width, height]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || balloonX === undefined || balloonY === undefined) return;
    const heightMax = () => map.getSize().y - 80;
    const popup = L.popup({
      className: "[&_.leaflet-popup-content]:m-3! [&_.leaflet-popup-content-wrapper]:rounded-xl!",
      minWidth: BALLOON_WIDTH,
      maxWidth: BALLOON_WIDTH,
      maxHeight: heightMax(),
      offset: [0, -12],
      autoPanPaddingTopLeft: [12, 12],
      // 右は、拡大ボタンの分を空ける。
      autoPanPaddingBottomRight: [60, 12],
      closeButton: false,
      closeOnEscapeKey: false,
    })
      .setLatLng([-balloonY * height, balloonX * width])
      .setContent(balloonBox)
      .openOn(map);
    // 中身の高さが変わったら、ピンの上に出し直す。
    const resized = new ResizeObserver(() => popup.update());
    resized.observe(balloonBox);
    // スマホの向きを変えたときも、全部見える位置に出し直す。
    const refit = () => {
      popup.options.maxHeight = heightMax();
      popup.update();
    };
    map.on("resize", refit);
    return () => {
      resized.disconnect();
      map.off("resize", refit);
      popup.remove();
    };
  }, [balloonBox, balloonX, balloonY, width, height]);

  return (
    <div className="flex flex-col gap-2">
      {/* isolate は、Leaflet の部品が開催日の切り替えやダイアログの上に出ないようにするため。 */}
      <div
        ref={box}
        role="region"
        aria-label={label}
        className="isolate h-[55svh] min-h-72 rounded-xl border bg-card! font-sans! [&_.leaflet-bar_a]:flex! [&_.leaflet-bar_a]:size-11! [&_.leaflet-bar_a]:items-center [&_.leaflet-bar_a]:justify-center"
      />
      {balloon && balloonPin && createPortal(balloon.content, balloonBox)}
      {failed && <p role="alert">マップの画像を読めません。電波のあるところで開き直してください。</p>}
    </div>
  );
}
