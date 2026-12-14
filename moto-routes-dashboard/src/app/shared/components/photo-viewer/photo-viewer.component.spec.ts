import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { PhotoViewerComponent } from './photo-viewer.component';

describe('PhotoViewerComponent', () => {
  let fixture: ComponentFixture<PhotoViewerComponent>;
  const element = (): HTMLElement => fixture.nativeElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    fixture = TestBed.createComponent(PhotoViewerComponent);
    fixture.componentRef.setInput('label', 'Fotos de Costa Brava');
    fixture.componentRef.setInput('photos', [{ url: 'https://ejemplo.test/a.jpg', alt: 'Una cala' }, { url: 'https://ejemplo.test/b.jpg' }]);
    await fixture.whenStable();
  });

  afterEach(() => element().querySelector('dialog')?.close());

  it('se abre en la foto elegida y las flechas dan la vuelta', async () => {
    fixture.componentInstance.open(0);
    await fixture.whenStable();
    const dialog = element().querySelector('dialog')!;
    expect(dialog.open).toBeTrue();
    expect(element().querySelector('img')?.alt).toBe('Una cala');

    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft' }));
    await fixture.whenStable();
    expect(element().querySelector('.num')?.textContent).toBe('2 de 2');
  });

  it('al cerrar no deja la foto puesta', async () => {
    fixture.componentInstance.open(1);
    await fixture.whenStable();
    const closed = new Promise((resolve) => element().querySelector('dialog')!.addEventListener('close', resolve, { once: true }));
    element().querySelector<HTMLButtonElement>('.close')!.click();
    await closed;
    await fixture.whenStable();
    expect(element().querySelector('dialog')?.open).toBeFalse();
    expect(element().querySelector('img')).toBeNull();
  });
});
