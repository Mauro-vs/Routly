import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { PHOTO_CREDITS } from '../../core/photos/photo-credits';
import { CreditsPageComponent } from './credits-page.component';

describe('CreditsPageComponent', () => {
  it('cada foto con su autor, su página y su licencia', () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(CreditsPageComponent);
    fixture.detectChanges();
    const items = [...(fixture.nativeElement as HTMLElement).querySelectorAll('li')];

    expect(items.length).toBe(PHOTO_CREDITS.length);
    items.forEach((item, index) => {
      const credit = PHOTO_CREDITS[index]!;
      const links = [...item.querySelectorAll('a')].map((link) => link.getAttribute('href'));
      expect(item.textContent).toContain(credit.author);
      expect(links).toContain(credit.page);
      expect(links).toContain(credit.licenseUrl);
    });
  });
});
