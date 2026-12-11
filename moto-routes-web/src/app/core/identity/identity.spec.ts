import { FormControl, FormGroup } from '@angular/forms';

import { documentProblem, documentValidator, maskDocument, normalizeDocument } from './identity';

describe('identity (ayuda en el cliente, como la API)', () => {
  it('normaliza: mayúsculas, sin espacios, puntos ni guiones', () => {
    expect(normalizeDocument(' 12.345.678-z ')).toBe('12345678Z');
  });

  it('DNI y NIE con su letra de control; pasaporte de 6 a 9', () => {
    expect(documentProblem('dni', '12345678Z')).toBeNull();
    expect(documentProblem('dni', '12345678A')).toContain('letra');
    expect(documentProblem('dni', '1234')).toContain('8 cifras');
    expect(documentProblem('nie', 'X1234567L')).toBeNull();
    expect(documentProblem('nie', 'X1234567A')).toContain('letra');
    expect(documentProblem('passport', 'AB123456')).toBeNull();
    expect(documentProblem('passport', 'AB1')).toContain('6 a 9');
  });

  it('enmascara: "DNI •••• 678Z"', () => {
    expect(maskDocument('dni', '678Z')).toBe('DNI •••• 678Z');
    expect(maskDocument('passport', null)).toBe('Pasaporte');
    expect(maskDocument(null, '678Z')).toBe('');
  });

  it('el validador de un grupo con tipo y número', () => {
    const group = new FormGroup(
      { documentType: new FormControl('dni'), documentNumber: new FormControl('12345678A') },
      { validators: documentValidator() },
    );
    expect(group.errors?.['document']).toContain('letra');
    group.patchValue({ documentNumber: '12345678Z' });
    expect(group.errors).toBeNull();
    const optional = new FormGroup(
      { documentType: new FormControl('dni'), documentNumber: new FormControl('') },
      { validators: documentValidator({ required: false }) },
    );
    expect(optional.errors).toBeNull();
  });
});
