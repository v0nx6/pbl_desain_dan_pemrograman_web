"use client";

/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ProductMedia } from "@/components/ui/product-media";
import { Button } from "@/components/ui/button";
import { SectionLabel } from "@/components/ui/label";
import { requestTryOn, type TryOnJob } from "@/lib/api";
import type { Product } from "@/lib/types";

const MAX_BYTES = 8 * 1024 * 1024;
const ACCEPTED_TYPES = ["image/jpeg", "image/jpg", "image/png", "image/webp"];

type Status = "idle" | "processing" | "done";

const categoryLabels: Record<string, string> = {
  upper_body: "Atasan",
  lower_body: "Bawahan",
  dresses: "Gaun / one-piece",
  tops: "Atasan",
  bottoms: "Bawahan",
  "one-pieces": "Gaun / one-piece",
};

export function TryOnStudio({
  initialSlug,
  garments,
  userName,
}: {
  initialSlug: string;
  garments: Product[];
  userName: string;
}) {
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [garment, setGarment] = useState(
    garments.some((item) => item.slug === initialSlug)
      ? initialSlug
      : (garments[0]?.slug ?? ""),
  );
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [job, setJob] = useState<TryOnJob | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraBusy, setCameraBusy] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<"environment" | "user">(
    "environment",
  );
  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const selectionRef = useRef<HTMLFieldSetElement>(null);
  const busyRef = useRef(false);
  const selectedGarment = garments.find((item) => item.slug === garment);

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  useEffect(() => {
    if (!cameraOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [cameraOpen]);

  useEffect(() => {
    if (!cameraOpen) return;

    let cancelled = false;
    const video = videoRef.current;

    async function startCamera() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraError(
          "Browser ini tidak bisa membuka kamera langsung. Pakai tombol Pilih foto.",
        );
        return;
      }

      setCameraBusy(true);
      setCameraError(null);

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 1920 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }

        streamRef.current = stream;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
        }
      } catch (cause) {
        if (cancelled) return;
        const name = cause instanceof DOMException ? cause.name : "";
        if (name === "NotAllowedError" || name === "SecurityError") {
          setCameraError(
            "Izin kamera ditolak. Izinkan akses kamera di browser, lalu coba lagi.",
          );
        } else if (name === "NotFoundError" || name === "OverconstrainedError") {
          setCameraError(
            "Kamera tidak ditemukan di perangkat ini. Pakai tombol Pilih foto.",
          );
        } else if (name === "NotReadableError") {
          setCameraError(
            "Kamera sedang dipakai aplikasi lain. Tutup aplikasi itu lalu coba lagi.",
          );
        } else {
          setCameraError(
            "Kamera tidak bisa dibuka. Pakai tombol Pilih foto sebagai gantinya.",
          );
        }
      } finally {
        if (!cancelled) setCameraBusy(false);
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      if (video) video.srcObject = null;
    };
  }, [cameraOpen, facingMode]);

  function closeCamera() {
    setCameraOpen(false);
    setCameraBusy(false);
    setCameraError(null);
  }

  function capturePhoto() {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0 || video.videoHeight === 0) {
      setCameraError("Kamera belum siap. Tunggu sebentar lalu coba lagi.");
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      setCameraError("Gagal mengambil foto. Pakai tombol Pilih foto.");
      return;
    }

    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setCameraError("Gagal mengambil foto. Pakai tombol Pilih foto.");
          return;
        }
        const file = new File([blob], `kamera-${Date.now()}.jpg`, {
          type: "image/jpeg",
        });
        acceptFile(file);
        closeCamera();
      },
      "image/jpeg",
      0.9,
    );
  }

  function resetResult() {
    setJob(null);
    setStatus("idle");
  }

  function acceptFile(file: File | undefined) {
    setError(null);
    resetResult();
    if (!file) return;

    if (!ACCEPTED_TYPES.includes(file.type)) {
      setError("Format foto harus JPG, JPEG, PNG, atau WEBP.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setError("Ukuran foto melebihi 8 MB. Coba foto lain.");
      return;
    }
    if (file.size === 0) {
      setError("File foto kosong. Pilih foto lain.");
      return;
    }

    setPhoto(file);
    setPreview(URL.createObjectURL(file));
  }

  function removePhoto() {
    setPhoto(null);
    setPreview(null);
    resetResult();
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }

  async function run() {
    if (busyRef.current) return;

    if (!photo) {
      setError("Unggah foto sebelum mencoba.");
      return;
    }
    if (!garment) {
      setError("Pilih pakaian yang ingin dicoba.");
      return;
    }

    busyRef.current = true;
    setError(null);
    setJob(null);
    setStatus("processing");

    try {
      const result = await requestTryOn({ photo, productSlug: garment });
      setJob(result);
      setStatus("done");
    } catch (cause) {
      setStatus("idle");
      setError(
        cause instanceof Error
          ? cause.message
          : "Try-on gagal. Coba lagi sebentar.",
      );
    } finally {
      busyRef.current = false;
    }
  }

  function backToSelection() {
    resetResult();
    setError(null);
    selectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  return (
    <div className="flex flex-1 flex-col pb-14">
      <header className="flex items-center justify-between px-5 pt-6 sm:px-8">
        <Link
          href="/"
          className="font-display text-lg uppercase tracking-[0.01em]"
        >
          Boutique NC
        </Link>
        <Link
          href="/akun"
          aria-label="Buka akun saya"
          className="inline-flex min-h-11 items-center rounded-full border border-line px-4 text-sm"
        >
          {userName.split(" ")[0]}
        </Link>
      </header>

      <div className="px-5 pt-8 sm:px-8">
        <p className="text-sm text-espresso-500">
          Halo, {userName.split(" ")[0]}
        </p>
        <h1 className="mt-1 font-display text-4xl leading-tight sm:text-5xl">
          AI Virtual Try-On
        </h1>
        <p className="mt-3 max-w-xl text-sm text-espresso-500">
          Unggah foto seluruh badan, pilih pakaian dari katalog, lalu lihat
          gambaran tampilannya.
        </p>

        <div className="mt-6 rounded-[var(--radius-card)] bg-ivory-50 p-4 sm:p-5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/jpg,image/png,image/webp"
            className="sr-only"
            onChange={(event) => {
              acceptFile(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          <div
            onDragOver={(event) => event.preventDefault()}
            onDrop={(event) => {
              event.preventDefault();
              acceptFile(event.dataTransfer.files?.[0]);
            }}
            className="rounded-2xl border border-dashed border-sand-500 p-3"
          >
            {preview ? (
              <div className="relative overflow-hidden rounded-xl bg-sand-200">
                <img
                  src={preview}
                  alt="Foto yang kamu unggah"
                  className="max-h-[420px] w-full object-cover"
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex min-h-[240px] w-full flex-col items-center justify-center rounded-xl px-6 py-10 text-center"
              >
                <span className="text-lg font-medium">Unggah fotomu</span>
                <span className="mt-1 text-sm text-espresso-500">
                  JPG, PNG, atau WEBP. Maksimal 8 MB.
                </span>
                <span className="mt-1 text-sm text-espresso-500">
                  Foto seluruh badan, berdiri lurus, cahaya cukup.
                </span>
              </button>
            )}
          </div>

          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex min-h-13 items-center justify-center rounded-full bg-espresso-900 px-6 text-sm font-medium text-ivory-50 transition-colors hover:bg-espresso-700"
            >
              {photo ? "Ganti foto" : "Pilih foto"}
            </button>
            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              className="inline-flex min-h-13 items-center justify-center rounded-full border border-line bg-ivory-50 px-6 text-sm font-medium transition-colors hover:border-espresso-700"
            >
              Ambil foto
            </button>
            <button
              type="button"
              onClick={removePhoto}
              disabled={!photo}
              className="inline-flex min-h-13 items-center justify-center rounded-full border border-line bg-ivory-50 px-6 text-sm font-medium transition-colors hover:border-espresso-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Hapus foto
            </button>
          </div>
        </div>

        <fieldset ref={selectionRef} className="mt-8 scroll-mt-6">
          <legend className="text-sm font-medium">Pilih pakaian</legend>
          {garments.length === 0 ? (
            <p className="mt-3 rounded-2xl border border-line bg-ivory-50 p-4 text-sm text-espresso-500">
              Belum ada produk dengan foto yang siap dipakai try-on.
            </p>
          ) : (
            <div className="mt-3 grid grid-cols-3 gap-3">
              {garments.map((item) => {
                const selected = garment === item.slug;
                return (
                  <label
                    key={item.slug}
                    className="block cursor-pointer rounded-2xl focus-within:outline-2 focus-within:outline-clay-500 focus-within:outline-offset-2"
                  >
                    <input
                      type="radio"
                      name="pakaian"
                      value={item.slug}
                      checked={selected}
                      onChange={() => {
                        setGarment(item.slug);
                        resetResult();
                        setError(null);
                      }}
                      className="sr-only"
                    />
                    <span
                      className={`block rounded-2xl border-2 p-1 transition-colors ${
                        selected ? "border-clay-500" : "border-transparent"
                      }`}
                    >
                      <ProductMedia
                        product={item}
                        showLabel={false}
                        radius="rounded-xl"
                        className="aspect-[3/4]"
                      />
                    </span>
                    <span className="mt-2 block text-xs leading-snug">
                      {item.name}
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </fieldset>

        {selectedGarment ? (
          <div className="mt-5 flex items-center gap-4 rounded-2xl border border-line bg-ivory-50 p-3">
            <div className="w-16 shrink-0">
              <ProductMedia
                product={selectedGarment}
                showLabel={false}
                radius="rounded-xl"
                className="aspect-[3/4]"
              />
            </div>
            <div className="min-w-0">
              <p className="text-xs tracking-[0.12em] text-espresso-500 uppercase">
                Pakaian dipilih
              </p>
              <p className="mt-1 font-medium">{selectedGarment.name}</p>
              <p className="mt-1 text-xs text-espresso-500">
                {categoryLabels[selectedGarment.tryOnCategory] ?? "Pakaian"} ·{" "}
                {selectedGarment.tryOnPhotoType === "flat-lay"
                  ? "Flat-lay"
                  : "Model"}
              </p>
            </div>
          </div>
        ) : null}

        <div className="mt-8 rounded-[var(--radius-card)] bg-ivory-50 p-4">
          {status === "done" && job ? (
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
              {job.imageUrl ? (
                <div className="relative w-full shrink-0 overflow-hidden rounded-xl sm:w-48">
                  <img
                    src={job.imageUrl}
                    alt={`Hasil try-on ${selectedGarment?.name ?? "pakaian pilihan"}`}
                    className="aspect-[3/4] w-full object-cover"
                  />
                </div>
              ) : null}
              <div className="min-w-0">
                <p className="font-medium">Hasil try-on</p>
                <p className="mt-1 text-sm text-espresso-500">{job.note}</p>
                <div className="mt-4 flex flex-wrap gap-2">
                  {job.imageUrl ? (
                    <a
                      href={`${job.imageUrl}?download=1`}
                      className="inline-flex min-h-11 items-center justify-center rounded-full bg-espresso-900 px-5 text-sm font-medium text-ivory-50 transition-colors hover:bg-espresso-700"
                    >
                      Unduh hasil
                    </a>
                  ) : null}
                  <button
                    type="button"
                    onClick={run}
                    className="min-h-11 rounded-full border border-line px-5 text-sm font-medium transition-colors hover:border-espresso-700"
                  >
                    Coba lagi
                  </button>
                  <button
                    type="button"
                    onClick={backToSelection}
                    className="min-h-11 rounded-full border border-line px-5 text-sm font-medium transition-colors hover:border-espresso-700"
                  >
                    Kembali ke pilihan
                  </button>
                </div>
              </div>
            </div>
          ) : status === "processing" ? (
            <div className="flex items-center gap-4 py-2">
              <span
                aria-hidden="true"
                className="size-6 animate-spin rounded-full border-2 border-line border-t-clay-500"
              />
              <div>
                <p className="font-medium">Sedang membuat try-on</p>
                <p role="status" className="text-sm text-espresso-500">
                  Prosesnya bisa sampai sekitar dua menit.
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-4">
              <div className="size-16 shrink-0 rounded-xl bg-sand-200" />
              <p className="text-sm text-espresso-500">
                Hasil try-on muncul di sini setelah kamu pilih foto dan
                pakaian.
              </p>
            </div>
          )}
        </div>

        {error ? (
          <p
            role="alert"
            className="mt-4 rounded-2xl border border-clay-500 bg-clay-50 p-4 text-sm text-clay-600"
          >
            {error}
          </p>
        ) : null}

        <Button
          size="lg"
          className="mt-6 w-full"
          onClick={run}
          disabled={status === "processing" || garments.length === 0}
        >
          {status === "processing"
            ? "Memproses..."
            : "Generate Virtual Try-On"}
        </Button>

        <div className="mt-6">
          <SectionLabel>Catatan</SectionLabel>
          <p className="mt-2 text-xs leading-relaxed text-espresso-500">
            Foto Anda hanya digunakan untuk membuat hasil try-on dan tidak
            disimpan. Hasil try-on cuma gambaran, warna dan bahan bisa beda
            dari produk aslinya.
          </p>
        </div>
      </div>

      {cameraOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Ambil foto dengan kamera"
          className="fixed inset-0 z-50 flex flex-col bg-espresso-900/95 px-4 pt-4 pb-6 backdrop-blur-sm sm:px-6"
        >
          <div className="mx-auto flex w-full max-w-md flex-1 flex-col">
            <div className="flex items-center justify-between text-ivory-50">
              <p className="font-medium">Ambil foto</p>
              <button
                type="button"
                onClick={closeCamera}
                className="inline-flex min-h-11 items-center rounded-full border border-ivory-50/30 px-4 text-sm"
              >
                Tutup
              </button>
            </div>

            <div className="relative mt-4 flex-1 overflow-hidden rounded-2xl bg-black">
              <video
                ref={videoRef}
                playsInline
                autoPlay
                muted
                aria-label="Pratinjau kamera"
                className="size-full object-cover"
              />
              {cameraBusy ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60 px-6 text-center text-ivory-50">
                  <span
                    aria-hidden="true"
                    className="size-8 animate-spin rounded-full border-2 border-ivory-50/30 border-t-ivory-50"
                  />
                  <p className="text-sm">Membuka kamera...</p>
                </div>
              ) : null}
              {cameraError ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-espresso-900/90 px-6 text-center text-ivory-50">
                  <p className="text-sm leading-relaxed">{cameraError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      fileInputRef.current?.click();
                      closeCamera();
                    }}
                    className="inline-flex min-h-11 items-center justify-center rounded-full bg-ivory-50 px-5 text-sm font-medium text-espresso-900"
                  >
                    Pilih dari galeri
                  </button>
                </div>
              ) : null}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={capturePhoto}
                disabled={cameraBusy || Boolean(cameraError)}
                className="col-span-2 inline-flex min-h-13 items-center justify-center rounded-full bg-ivory-50 px-6 text-sm font-medium text-espresso-900 transition-colors hover:bg-ivory-100 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Jepret foto
              </button>
              <button
                type="button"
                onClick={() =>
                  setFacingMode((mode) =>
                    mode === "environment" ? "user" : "environment",
                  )
                }
                disabled={cameraBusy || Boolean(cameraError)}
                className="inline-flex min-h-11 items-center justify-center rounded-full border border-ivory-50/30 px-4 text-sm text-ivory-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {facingMode === "environment" ? "Kamera depan" : "Kamera belakang"}
              </button>
              <button
                type="button"
                onClick={closeCamera}
                className="inline-flex min-h-11 items-center justify-center rounded-full border border-ivory-50/30 px-4 text-sm text-ivory-50"
              >
                Batal
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
