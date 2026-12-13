import { InjectionToken } from '@angular/core';

/** Lee un QR de un fotograma del vídeo: su texto o null si no hay */
export type QrDetect = (video: HTMLVideoElement) => Promise<string | null>;

interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<{ rawValue: string }[]>;
}
interface BarcodeDetectorClass {
  new (options: { formats: string[] }): BarcodeDetectorLike;
  getSupportedFormats?(): Promise<string[]>;
}

/**
 * El lector de QR: BarcodeDetector si el navegador lo tiene (Chrome en Android) y, si no, jsQR
 * (Safari, Firefox), que solo se descarga entonces. Un token para cambiarlo en los specs.
 */
export const QR_DETECTOR = new InjectionToken<() => Promise<QrDetect>>('QR_DETECTOR', {
  providedIn: 'root',
  factory: () => createQrDetector,
});

/** La cámara de atrás. Un token para los specs */
export const QR_CAMERA = new InjectionToken<() => Promise<MediaStream>>('QR_CAMERA', {
  providedIn: 'root',
  factory: () => () => navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }),
});

export async function createQrDetector(): Promise<QrDetect> {
  const Detector = (globalThis as { BarcodeDetector?: BarcodeDetectorClass }).BarcodeDetector;
  const formats = Detector ? await Detector.getSupportedFormats?.().catch(() => []) : [];
  if (Detector && formats?.includes('qr_code')) {
    const detector = new Detector({ formats: ['qr_code'] });
    return async (video) => (await detector.detect(video))[0]?.rawValue ?? null;
  }
  const jsQR = (await import('jsqr')).default;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d', { willReadFrequently: true });
  return async (video) => {
    const { videoWidth: width, videoHeight: height } = video;
    if (!context || !width || !height) return null;
    canvas.width = width;
    canvas.height = height;
    context.drawImage(video, 0, 0, width, height);
    const image = context.getImageData(0, 0, width, height);
    return jsQR(image.data, width, height, { inversionAttempts: 'dontInvert' })?.data ?? null;
  };
}
