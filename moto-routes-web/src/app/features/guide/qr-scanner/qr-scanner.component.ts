import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, inject, output, signal, viewChild } from '@angular/core';

import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { QR_CAMERA, QR_DETECTOR, QrDetect } from './qr-detector';

/** Cada cuánto se mira un fotograma (ms) */
const EVERY_MS = 200;

/**
 * El escáner del guía (UI): abre la cámara de atrás y lee QR sin parar mientras está abierta,
 * avisando con scanned (el mismo QR muchas veces: quien lo usa decide si cuenta). Cierra la cámara
 * al cerrarlo o al salir de la página.
 */
@Component({
  selector: 'app-qr-scanner',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './qr-scanner.component.html',
  styleUrl: './qr-scanner.component.css',
})
export class QrScannerComponent {
  readonly scanned = output<string>();

  private readonly camera = inject(QR_CAMERA);
  private readonly createDetector = inject(QR_DETECTOR);
  private readonly video = viewChild.required<ElementRef<HTMLVideoElement>>('video');
  protected readonly active = signal(false);
  protected readonly starting = signal(false);
  protected readonly error = signal<string | null>(null);
  private stream: MediaStream | null = null;
  private detect: QrDetect | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  async start(): Promise<void> {
    if (this.active() || this.starting()) return;
    this.starting.set(true);
    this.error.set(null);
    try {
      this.detect ??= await this.createDetector();
      this.stream = await this.camera();
      this.active.set(true);
      const video = this.video().nativeElement;
      video.srcObject = this.stream;
      await video.play().catch(() => undefined);
      this.loop();
    } catch (error) {
      this.stop();
      this.error.set(
        (error as { name?: string })?.name === 'NotAllowedError'
          ? 'No hay permiso para usar la cámara. Dáselo en el navegador o escribe el código a mano.'
          : 'No se ha podido abrir la cámara. Escribe el código a mano.',
      );
    } finally {
      this.starting.set(false);
    }
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    for (const track of this.stream?.getTracks() ?? []) track.stop();
    this.stream = null;
    this.active.set(false);
  }

  private loop(): void {
    this.timer = setTimeout(async () => {
      const video = this.video().nativeElement;
      if (!this.active() || !this.detect) return;
      try {
        const text = await this.detect(video);
        if (text && this.active()) this.scanned.emit(text);
      } catch {
        // Un fotograma que no se puede leer: el siguiente
      }
      if (this.active()) this.loop();
    }, EVERY_MS);
  }
}
