import { SetMetadata } from '@nestjs/common';

export const CLAVE_REQUIERE_MODULO = 'requiereModulo';

// Una lista permite entrar con cualquiera de los módulos indicados.
export const RequiereModulo = (nombreModulo: string | readonly string[]) =>
  SetMetadata(CLAVE_REQUIERE_MODULO, nombreModulo);
