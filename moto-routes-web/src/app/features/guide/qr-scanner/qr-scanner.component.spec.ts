import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { QR_CAMERA, QR_DETECTOR } from './qr-detector';
import { QrScannerComponent } from './qr-scanner.component';

/** Un BarcodeDetector falso: devuelve, por orden, lo que haya en reads */
function fakeDetector(reads: (string | null)[]) {
  return async () => async () => reads.shift() ?? null;
}

describe('QrScannerComponent', () => {
  let stopped: jasmine.Spy;

  function render(reads: (string | null)[], camera: () => Promise<MediaStream>) {
    TestBed.configureTestingModule({
      imports: [QrScannerComponent],
      providers: [provideZonelessChangeDetection(), { provide: QR_DETECTOR, useValue: fakeDetector(reads) }, { provide: QR_CAMERA, useValue: camera }],
    });
    const fixture = TestBed.createComponent(QrScannerComponent);
    spyOn(HTMLMediaElement.prototype, 'play').and.resolveTo();
    fixture.detectChanges();
    return fixture;
  }

  const stream = () => {
    stopped = jasmine.createSpy('stop');
    return { getTracks: () => [{ stop: stopped }] } as unknown as MediaStream;
  };
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  it('abre la cámara, lee sin parar y avisa de cada QR; al cerrar, apaga la cámara', async () => {
    const fixture = render([null, 'token-1', 'token-1'], async () => stream());
    const scanned: string[] = [];
    fixture.componentInstance.scanned.subscribe((text) => scanned.push(text));
    const element: HTMLElement = fixture.nativeElement;
    // El <video> falso no acepta un stream de mentira
    spyOnProperty(HTMLMediaElement.prototype, 'srcObject', 'set').and.stub();
    element.querySelector<HTMLButtonElement>('button')!.click();
    await wait(700);
    fixture.detectChanges();
    expect(scanned).toEqual(['token-1', 'token-1']);
    expect(element.querySelector<HTMLElement>('.frame')!.hidden).toBeFalse();

    [...element.querySelectorAll('button')].find((button) => button.textContent?.includes('Cerrar'))!.click();
    fixture.detectChanges();
    expect(stopped).toHaveBeenCalled();
    expect(element.querySelector<HTMLElement>('.frame')!.hidden).toBeTrue();
  });

  it('sin permiso para la cámara: lo dice y propone el código a mano', async () => {
    const fixture = render([], async () => {
      throw Object.assign(new Error('x'), { name: 'NotAllowedError' });
    });
    const element: HTMLElement = fixture.nativeElement;
    element.querySelector<HTMLButtonElement>('button')!.click();
    await wait(0);
    fixture.detectChanges();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('No hay permiso para usar la cámara');
  });
});
