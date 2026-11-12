import { Injectable } from '@nestjs/common';
import { OracleService } from '../../base-datos/oracle/oracle.service';
import { LoggerService } from '../../comun/logger/logger.service';
import { PermisosPosicionRepository } from './permisos-posicion.repository';
import { MODULOS_ADMINISTRABLES } from './permisos.constantes';

interface FilaModulo {
  MODULO: string;
}

@Injectable()
export class AutenticacionRepository {
  constructor(
    private readonly oracle: OracleService,
    private readonly logger: LoggerService,
    private readonly posiciones: PermisosPosicionRepository,
  ) {}

  async obtenerModulosPorUsuario(usuario: string): Promise<string[]> {
    const directos = await this.obtenerModulosDirectos(usuario);
    let modulos = directos;
    try {
      const heredados = await this.posiciones.obtenerPorUsuario(usuario);
      modulos = [...directos, ...heredados.map((permiso) => permiso.modulo)];
    } catch {
      this.logger.advertencia(
        'No se pudieron consultar permisos por posición; solo se reconocen los permisos individuales.',
        { usuario },
      );
    }
    const permitidos = new Set<string>(MODULOS_ADMINISTRABLES.map(({ clave }) => clave));
    return [...new Set(modulos.filter((modulo) => permitidos.has(modulo)))];
  }

  async obtenerModulosDirectos(usuario: string): Promise<string[]> {
    const sql = `
      SELECT modulo
      FROM   dwh_suka.dim_ci_admin
      WHERE  LOWER(usuario) = LOWER(:usuario)
    `;
    const filas = await this.oracle.ejecutar<FilaModulo>(sql, { usuario });
    return filas.map((f) => f.MODULO);
  }

  async actualizarUltimoAcceso(usuario: string): Promise<void> {
    const sql = `
      UPDATE dwh_suka.dim_ci_admin
      SET    ultimo_acceso = SYSDATE
      WHERE  LOWER(usuario) = LOWER(:usuario)
    `;
    try {
      await this.oracle.ejecutar(sql, { usuario });
    } catch (error) {
      this.logger.advertencia('No fue posible actualizar ultimo_acceso de dim_ci_admin', {
        usuario,
        error: (error as Error).message,
      });
    }
  }
}
