import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { PhotoViewerComponent, ViewerPhoto } from './photo-viewer.component';

describe('PhotoViewerComponent', () => {
  const PHOTOS: ViewerPhoto[] = [
    { _id: 'a', url: 'https://example.com/a.jpg', alt: 'Sa Calobra', credit: { text: 'Foto: Ana · Unsplash', href: 'https://unsplash.com/photos/a' } },
    { _id: 'b', url: 'https://example.com/b.jpg' },
    { _id: 'c', url: 'https://example.com/c.jpg', alt: 'Sóller' },
  ];
  let opener: HTMLButtonElement;

  beforeEach(() => {
    opener = document.createElement('button');
    document.body.append(opener);
  });
  afterEach(() => opener.remove());

  function open(photos = PHOTOS, index = 0) {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(PhotoViewerComponent);
    fixture.componentRef.setInput('photos', photos);
    document.body.append(fixture.nativeElement);
    fixture.detectChanges();
    opener.focus();
    fixture.componentInstance.open(index);
    fixture.detectChanges();
    const dialog: HTMLDialogElement = fixture.nativeElement.querySelector('dialog');
    const press = (key: string) => {
      dialog.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      fixture.detectChanges();
    };
    const counter = () => dialog.querySelector('figcaption .num')?.textContent;
    return { fixture, dialog, press, counter };
  }

  it('se abre en la foto que se pide, con su texto y su crédito', () => {
    const { dialog, counter } = open();

    expect(dialog.open).toBeTrue();
    expect(counter()).toBe('1 de 3');
    expect(dialog.querySelector('img')?.alt).toBe('Sa Calobra');
    expect(dialog.querySelector('figcaption a')?.getAttribute('href')).toBe('https://unsplash.com/photos/a');
  });

  it('las flechas pasan de foto y dan la vuelta', () => {
    const { press, counter, dialog } = open();
    press('ArrowRight');
    expect(counter()).toBe('2 de 3');
    expect(dialog.querySelector('figcaption a')).toBeNull();
    press('ArrowLeft');
    press('ArrowLeft');
    expect(counter()).toBe('3 de 3');
  });

  it('al cerrar (como con Escape) el foco vuelve a donde estaba', async () => {
    const { dialog } = open();
    expect(document.activeElement).not.toBe(opener);

    // Escape lo gestiona el navegador: pide cerrar (cancel) y cierra
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    dialog.close();

    expect(dialog.open).toBeFalse();
    expect(document.activeElement).toBe(opener);
  });

  it('con una sola foto no hay anterior ni siguiente', () => {
    const { dialog, press, counter } = open([PHOTOS[0]!]);
    expect(dialog.querySelector('.nav')).toBeNull();
    press('ArrowRight');
    expect(counter()).toBe('1 de 1');
  });
});
