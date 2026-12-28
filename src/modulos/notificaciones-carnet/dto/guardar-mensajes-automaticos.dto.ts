import { ApiProperty } from '@nestjs/swagger';
import { Transform, TransformFnParams } from 'class-transformer';
import { IsInt, IsString, Matches, Max, Min } from 'class-validator';
import { ConfiguracionMensajes } from '../interfaces/mensajes-automaticos.interface';

// Leer el valor original evita convertir números y booleanos en mensajes con la conversión implícita.
function normalizarTexto({ obj, key }: TransformFnParams): unknown {
  const valor = (obj as Record<string, unknown>)[key];
  return typeof valor === 'string' ? valor.trim().replace(/\r\n?/g, '\n') : valor;
}

export class GuardarMensajesAutomaticosDto implements ConfiguracionMensajes {
  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(2147483647)
  revision!: number;

  @ApiProperty({ maxLength: 2000 })
  @Transform(normalizarTexto)
  @IsString()
  @Matches(/^[^{}]{1,2000}$/, {
    message: 'Escribe la asignación sin llaves y con hasta 2,000 caracteres.',
  })
  asignacion!: string;

  @ApiProperty({ maxLength: 2000 })
  @Transform(normalizarTexto)
  @IsString()
  @Matches(/^[^{}]{1,2000}$/, {
    message: 'Escribe la baja sin llaves y con hasta 2,000 caracteres.',
  })
  baja!: string;

  @ApiProperty({
    maxLength: 2000,
    description: 'Las variables {frecuenciaAnterior} y {frecuenciaNueva} son opcionales.',
  })
  @Transform(normalizarTexto)
  @IsString()
  @Matches(/^[\s\S]{1,2000}$/, {
    message: 'Escribe el cambio de frecuencia con hasta 2,000 caracteres.',
  })
  @Matches(/^(?:[^{}]|\{frecuencia(?:Anterior|Nueva)\})*$/, {
    message: 'Solo se permiten las variables {frecuenciaAnterior} y {frecuenciaNueva}.',
  })
  frecuencia!: string;
}
