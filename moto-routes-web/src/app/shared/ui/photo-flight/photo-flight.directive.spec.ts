import { CUSTOM_ELEMENTS_SCHEMA, ChangeDetectionStrategy, Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ViewTransitionInfo } from '@angular/router';

import { FLIGHT_NAME, PhotoFlight, onViewTransition } from '../../../core/motion/photo-flight';
import { PhotoFlightDirective } from './photo-flight.directive';

@Component({
  imports: [PhotoFlightDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @for (slug of slugs; track slug) {
      <button [appPhotoFlight]="slug"><ui-photo><img [src]="'data:,' + slug" alt="" /></ui-photo></button>
    }
  `,
  schemas: [CUSTOM_ELEMENTS_SCHEMA],
})
class CardsComponent {
  readonly slugs = ['calas', 'pirineo'];
}

describe('PhotoFlightDirective', () => {
  async function render(): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(CardsComponent);
    document.body.append(fixture.nativeElement);
    await fixture.whenStable();
    return fixture.nativeElement;
  }

  const names = (element: HTMLElement): string[] =>
    Array.from(element.querySelectorAll<HTMLElement>('ui-photo')).map((photo) => photo.style.viewTransitionName);

  beforeEach(() => TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] }));

  it('solo lleva el nombre la foto de la tarjeta pulsada, y se apunta para el detalle', async () => {
    const element = await render();
    const [first, second] = Array.from(element.querySelectorAll('button'));
    first!.click();
    second!.click();
    expect(names(element)).toEqual(['none', FLIGHT_NAME]);
    expect(TestBed.inject(PhotoFlight).current()).toEqual({ slug: 'pirineo', src: 'data:,pirineo' });
  });

  it('al volver, la tarjeta de la que se salió recibe la foto', async () => {
    TestBed.inject(PhotoFlight).start({ slug: 'calas', src: 'data:,calas' });
    const element = await render();
    expect(names(element)).toEqual([FLIGHT_NAME, '']);
  });
});

describe('onViewTransition', () => {
  const page = (...paths: string[]) => ({ url: paths.map((path) => ({ path })), firstChild: null }) as unknown as ViewTransitionInfo['to'];

  function run(from: ViewTransitionInfo['to'], to: ViewTransitionInfo['to'], reduced = false) {
    spyOn(window, 'matchMedia').and.returnValue({ matches: reduced } as MediaQueryList);
    const transition = jasmine.createSpyObj('transition', ['skipTransition'], { ready: Promise.resolve(), finished: Promise.resolve() });
    onViewTransition({ transition, from, to } as ViewTransitionInfo);
    return transition.skipTransition;
  }

  it('anima al cambiar de página', () => {
    expect(run(page('experiencias'), page('experiencias', 'calas'))).not.toHaveBeenCalled();
  });

  it('no si solo cambian los filtros (la misma página), ni con movimiento reducido', () => {
    expect(run(page('experiencias'), page('experiencias'))).toHaveBeenCalled();
  });

  it('con movimiento reducido, nunca', () => {
    expect(run(page('experiencias'), page('experiencias', 'calas'), true)).toHaveBeenCalled();
  });
});
