import { ChangeDetectionStrategy, Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { RevealDirective } from './reveal.directive';

@Component({
  imports: [RevealDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<div [style.height.px]="4000"></div><ul appReveal><li>Uno</li><li>Dos</li></ul>`,
})
class ListComponent {}

describe('RevealDirective', () => {
  const original = window.IntersectionObserver;
  let notify: (visible: boolean) => void;

  async function render(reduced: boolean): Promise<HTMLElement> {
    spyOn(window, 'matchMedia').and.returnValue({ matches: reduced } as MediaQueryList);
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(ListComponent);
    await fixture.whenStable();
    return fixture.nativeElement.querySelector('ul');
  }

  beforeEach(() => {
    notify = () => undefined;
    window.IntersectionObserver = class {
      constructor(callback: IntersectionObserverCallback) {
        notify = (visible) => callback([{ isIntersecting: visible } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
      }
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof IntersectionObserver;
  });

  afterEach(() => (window.IntersectionObserver = original));

  it('espera a que se llegue a la lista y entonces entran sus piezas, en cascada', async () => {
    const list = await render(false);
    expect(list.style.opacity).toBe('0');
    notify(false);
    expect(list.style.opacity).toBe('0');

    notify(true);
    expect(list.style.opacity).toBe('');
    const delays = Array.from(list.children).map((item) => item.getAnimations()[0]?.effect?.getTiming().delay);
    expect(delays).toEqual([0, 60]);
  });

  it('con movimiento reducido todo está en su sitio desde el principio', async () => {
    const list = await render(true);
    expect(list.style.opacity).toBe('');
  });
});
