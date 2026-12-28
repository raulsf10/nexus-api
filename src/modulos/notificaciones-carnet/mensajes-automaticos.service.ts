import { Injectable } from '@nestjs/common';
import { SqlServerService } from '../../base-datos/sql-server/sql-server.service';
import { CodigosError } from '../../comun/enums/codigos-error.enum';
import { ExcepcionNegocio } from '../../comun/excepciones/excepcion-negocio';
import { LoggerService } from '../../comun/logger/logger.service';
import {
  ConfiguracionMensajes,
  MensajesAutomaticos,
} from './interfaces/mensajes-automaticos.interface';
import { MENSAJES_PREDETERMINADOS } from './plantilla-carnet';

@Injectable()
export class MensajesAutomaticosService {
  constructor(
    private readonly sql: SqlServerService,
    private readonly logger: LoggerService,
  ) {}

  private async leer(): Promise<ConfiguracionMensajes> {
    const [fila] = await this.sql.ejecutar<ConfiguracionMensajes>(
      'SELECT asignacion, baja, frecuencia, revision FROM dbo.CI_CARNET_MENSAJES WHERE id_configuracion = 1',
    );
    if (!fila) {
      throw new ExcepcionNegocio(
        CodigosError.SQL_SERVER_ERROR,
        'Falta inicializar los mensajes automáticos de Notificaciones.',
        503,
      );
    }
    return fila;
  }

  async consultar() {
    return { mensajes: await this.leer(), predeterminados: MENSAJES_PREDETERMINADOS };
  }

  async guardar(datos: ConfiguracionMensajes, usuario: string) {
    const [mensajes] = await this.sql.ejecutar<ConfiguracionMensajes>(
      `UPDATE dbo.CI_CARNET_MENSAJES
       SET asignacion = @asignacion, baja = @baja, frecuencia = @frecuencia,
           revision = revision + 1, usuario_actualizacion = @usuario, fecha_actualizacion = SYSUTCDATETIME()
       OUTPUT inserted.asignacion, inserted.baja, inserted.frecuencia, inserted.revision
       WHERE id_configuracion = 1 AND revision = @revision`,
      { ...datos, usuario },
    );
    if (!mensajes) {
      throw new ExcepcionNegocio(
        CodigosError.VALIDACION,
        'Otra persona actualizó los mensajes. Copia tus cambios y vuelve a cargar los textos antes de guardar.',
        409,
      );
    }
    return { mensajes, predeterminados: MENSAJES_PREDETERMINADOS };
  }

  async paraEnvio(): Promise<MensajesAutomaticos> {
    try {
      return await this.leer();
    } catch {
      // Durante una actualización, la API puede arrancar antes de que se aplique el script SQL.
      this.logger.advertencia(
        'No se pudieron leer los mensajes de CARNET. Se usarán los textos predeterminados.',
      );
      return MENSAJES_PREDETERMINADOS;
    }
  }
}
