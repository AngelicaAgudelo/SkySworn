import { BadRequestException } from '@nestjs/common';
import { IsInt, IsString, Matches, ValidateNested } from 'class-validator';
import { Type } from 'class-transformer';
import type { ApiErrorResponse } from '@skysworn/shared';
import { createValidationPipe } from './validation.pipe';

class ChildDto {
  @IsInt({ message: 'Debe ser entero' })
  value: number;
}

class SampleDto {
  @Matches(/^[A-Z]{3}$/, { message: 'Debe tener 3 letras' })
  code: string;

  @IsString()
  name: string;

  @ValidateNested()
  @Type(() => ChildDto)
  child: ChildDto;
}

const metadata = { type: 'query' as const, metatype: SampleDto, data: '' };

async function getErrorBody(value: unknown): Promise<ApiErrorResponse> {
  try {
    await createValidationPipe().transform(value, metadata);
  } catch (error) {
    expect(error).toBeInstanceOf(BadRequestException);
    return (error as BadRequestException).getResponse() as ApiErrorResponse;
  }
  throw new Error('Se esperaba BadRequestException');
}

describe('createValidationPipe', () => {
  const valid = { code: 'BOG', name: 'Bogotá', child: { value: 1 } };

  it('transforma a la clase del DTO cuando el input es válido', async () => {
    const result = await createValidationPipe().transform(valid, metadata);
    expect(result).toBeInstanceOf(SampleDto);
  });

  it('rechaza campos extra (forbidNonWhitelisted) con el campo señalado', async () => {
    const body = await getErrorBody({ ...valid, foo: 1 });
    expect(body.statusCode).toBe(400);
    expect(body.error).toBe('Bad Request');
    expect(body.errors).toEqual([{ field: 'foo', message: 'Campo no permitido' }]);
  });

  it('reporta cada campo inválido, incluidos los anidados, con su mensaje', async () => {
    const body = await getErrorBody({ code: 'B0G', name: 'x', child: { value: 'a' } });
    expect(body.errors).toEqual(
      expect.arrayContaining([
        { field: 'code', message: 'Debe tener 3 letras' },
        { field: 'child.value', message: 'Debe ser entero' },
      ]),
    );
    expect(body.message).toEqual(expect.any(String));
  });
});
