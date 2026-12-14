import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { PhotoComponent } from './photo.component';

describe('PhotoComponent', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [PhotoComponent], providers: [provideZonelessChangeDetection()] });
  });

  function render(inputs: Record<string, unknown>) {
    const fixture = TestBed.createComponent(PhotoComponent);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    return fixture;
  }

  it('con url, una imagen con su alt, su tamaño y carga diferida', () => {
    const img: HTMLImageElement = render({ src: 'https://example.com/a.jpg', alt: 'Costa Brava' }).nativeElement.querySelector('img');

    expect(img.getAttribute('src')).toBe('https://example.com/a.jpg');
    expect(img.alt).toBe('Costa Brava');
    expect(img.getAttribute('width')).toBe('1200');
    expect(img.getAttribute('height')).toBe('800');
    expect(img.getAttribute('loading')).toBe('lazy');
  });

  it('mientras la foto no llega se ve el paisaje, y al cargar aparece encima', () => {
    const fixture = render({ src: 'https://example.com/lenta.jpg', seed: 'costa' });
    const img: HTMLImageElement = fixture.nativeElement.querySelector('img');

    expect(fixture.nativeElement.querySelector('svg')).not.toBeNull();
    expect(img.classList).not.toContain('is-loaded');

    img.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(img.classList).toContain('is-loaded');
  });

  it('con prioridad, la primera imagen se pide enseguida', () => {
    const img: HTMLImageElement = render({ src: 'https://example.com/a.jpg', priority: true }).nativeElement.querySelector('img');

    expect(img.getAttribute('loading')).toBe('eager');
    expect(img.getAttribute('fetchpriority')).toBe('high');
  });

  it('sin url, el paisaje de la marca, sin imagen rota', () => {
    const element: HTMLElement = render({ src: null, seed: 'costa' }).nativeElement;

    expect(element.querySelector('img')).toBeNull();
    expect(element.querySelector('svg')).not.toBeNull();
  });

  it('si la imagen no carga, pasa al paisaje', () => {
    const fixture = render({ src: 'https://example.com/rota.jpg' });
    fixture.nativeElement.querySelector('img').dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('img')).toBeNull();
    expect(fixture.nativeElement.querySelector('svg')).not.toBeNull();
  });

  it('el mismo seed da siempre el mismo paisaje, y otro seed, otro', () => {
    // Los trazados (el id del degradado es único por instancia y no cuenta)
    const draw = (seed: string): string =>
      [...render({ src: null, seed }).nativeElement.querySelectorAll('svg path')].map((path) => path.getAttribute('d')).join('|');

    expect(draw('pirineo')).toBe(draw('pirineo'));
    expect(draw('pirineo')).not.toBe(draw('costa'));
  });

  it('con una foto de Unsplash, srcset con cada ancho y sizes', () => {
    const img: HTMLImageElement = render({
      src: 'https://images.unsplash.com/photo-1?w=1600&q=75&fm=jpg&fit=crop&auto=format',
      sizes: '(min-width: 1024px) 50vw, 100vw',
    }).nativeElement.querySelector('img');

    const srcset = img.getAttribute('srcset') ?? '';
    expect(srcset.split(', ').map((candidate) => candidate.split(' ')[1])).toEqual(['400w', '640w', '1024w', '1600w', '2400w']);
    expect(srcset).toContain('https://images.unsplash.com/photo-1?w=640&q=75&fm=jpg&fit=crop&auto=format 640w');
    expect(img.getAttribute('sizes')).toBe('(min-width: 1024px) 50vw, 100vw');
  });

  it('con una foto de Wikimedia Commons, srcset cambiando width, con los anchos que de verdad tiene', () => {
    const img: HTMLImageElement = render({
      src: 'https://commons.wikimedia.org/wiki/Special:FilePath/Moto%20roja.jpg?width=1600',
      widths: [320, 960],
    }).nativeElement.querySelector('img');

    expect(img.getAttribute('srcset')).toBe(
      'https://commons.wikimedia.org/wiki/Special:FilePath/Moto%20roja.jpg?width=500 500w, ' +
        'https://commons.wikimedia.org/wiki/Special:FilePath/Moto%20roja.jpg?width=960 960w',
    );
  });

  it('en Wikimedia Commons no se pide más de 1920 px: por encima sirve el original', () => {
    const img: HTMLImageElement = render({
      src: 'https://commons.wikimedia.org/wiki/Special:FilePath/Moto.jpg?width=1600',
    }).nativeElement.querySelector('img');

    const widths = (img.getAttribute('srcset') ?? '').split(', ').map((candidate) => candidate.split(' ')[1]);
    expect(widths).toEqual(['500w', '960w', '1280w', '1920w']);
  });

  it('con una URL de otro sitio, la foto tal cual, sin srcset ni sizes', () => {
    const img: HTMLImageElement = render({ src: 'https://example.com/a.jpg?w=1600' }).nativeElement.querySelector('img');

    expect(img.hasAttribute('srcset')).toBeFalse();
    expect(img.hasAttribute('sizes')).toBeFalse();
  });

  it('con crédito, una pastilla que enlaza a la página de la foto en otra pestaña', () => {
    const element: HTMLElement = render({
      src: 'https://images.unsplash.com/photo-1',
      credit: { text: 'Foto: Ana · Unsplash', href: 'https://unsplash.com/photos/abc' },
    }).nativeElement;
    const link = element.querySelector<HTMLAnchorElement>('a.credit');

    expect(link?.textContent?.trim()).toBe('Foto: Ana · Unsplash');
    expect(link?.getAttribute('href')).toBe('https://unsplash.com/photos/abc');
    expect(link?.target).toBe('_blank');
    expect(link?.rel).toContain('noopener');
  });

  it('sin crédito no hay pastilla, y si la foto no carga tampoco (no se acredita el paisaje)', () => {
    expect(render({ src: 'https://images.unsplash.com/photo-1' }).nativeElement.querySelector('.credit')).toBeNull();

    const fixture = render({ src: 'https://images.unsplash.com/photo-1', credit: { text: 'Foto: Ana · Unsplash', href: null } });
    expect(fixture.nativeElement.querySelector('span.credit')).not.toBeNull();
    fixture.nativeElement.querySelector('img').dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.credit')).toBeNull();
  });
});
