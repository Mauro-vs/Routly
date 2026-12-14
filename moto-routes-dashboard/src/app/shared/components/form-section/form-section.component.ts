import { ChangeDetectionStrategy, Component, input } from '@angular/core';

let nextId = 0;

/**
 * Un bloque de un formulario: a la izquierda, de qué va; a la derecha, sus campos. Si no cabe, el
 * título va encima.
 *
 *   <ui-form-section heading="Recorrido" description="De dónde sale y adónde llega.">
 *     <ui-form-field …>…</ui-form-field>
 *   </ui-form-section>
 */
@Component({
  selector: 'ui-form-section',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section [attr.aria-labelledby]="headingId">
      <header>
        <h2 [id]="headingId">{{ heading() }}</h2>
        @if (description()) {
          <p>{{ description() }}</p>
        }
      </header>
      <div class="form-grid"><ng-content /></div>
    </section>
  `,
  styleUrl: './form-section.component.css',
})
export class FormSectionComponent {
  readonly heading = input.required<string>();
  readonly description = input('');

  protected readonly headingId = `form-section-${nextId++}`;
}
