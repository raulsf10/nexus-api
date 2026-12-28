import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { CLAVE_REQUIERE_MODULO } from '../../../comun/decoradores/requiere-modulo.decorator';
import { CodigosError } from '../../../comun/enums/codigos-error.enum';
import { ExcepcionNegocio } from '../../../comun/excepciones/excepcion-negocio';
import { UsuarioJwtInterface } from '../../../comun/interfaces/usuario-jwt.interface';

@Injectable()
export class RequiereModuloGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const moduloRequerido = this.reflector.getAllAndOverride<string | readonly string[] | undefined>(
      CLAVE_REQUIERE_MODULO,
      [context.getHandler(), context.getClass()],
    );
    if (!moduloRequerido) return true;

    const peticion = context
      .switchToHttp()
      .getRequest<Request & { user?: UsuarioJwtInterface }>();
    const usuario = peticion.user;
    if (!usuario) {
      throw new ExcepcionNegocio(CodigosError.NO_AUTENTICADO, 'Sesión requerida.', 401);
    }
    const opciones = typeof moduloRequerido === 'string' ? [moduloRequerido] : moduloRequerido;
    if (!opciones.some((modulo) => usuario.modulos.includes(modulo))) {
      throw new ExcepcionNegocio(
        CodigosError.NO_AUTORIZADO,
        `No tiene acceso al módulo: ${opciones.join(' o ')}`,
        403,
      );
    }
    return true;
  }
}
