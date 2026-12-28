import { Module } from '@nestjs/common';
import { InformesModule } from '../informes/informes.module';
import { NotificacionesCarnetRepositoryOracle } from './notificaciones-carnet.repository.oracle';
import { NotificacionesCarnetService } from './notificaciones-carnet.service';
import { NotificacionesCarnetController } from './notificaciones-carnet.controller';
import { NotificacionesProgramadasRepository } from './notificaciones-programadas.repository';
import { SlaCarnetService } from './sla-carnet.service';
import { CarnetRepositoryOracle } from '../carnet/carnet.repository.oracle';
import { CarnetRepositorySqlServer } from '../carnet/carnet.repository.sql-server';
import { HistorialCarnetModule } from '../historial-carnet/historial-carnet.module';
import { CorreosPersonalizadosService } from './correos-personalizados.service';
import { ConfiguracionSlaService } from './configuracion-sla.service';
import { ConfiguracionSlaController } from './configuracion-sla.controller';
import { MensajesAutomaticosService } from './mensajes-automaticos.service';
import { ExcepcionesNotificacionesService } from './excepciones-notificaciones.service';
import { ExcepcionesNotificacionesController } from './excepciones-notificaciones.controller';

@Module({
  imports: [InformesModule, HistorialCarnetModule],
  controllers: [
    NotificacionesCarnetController,
    ConfiguracionSlaController,
    ExcepcionesNotificacionesController,
  ],
  providers: [
    MensajesAutomaticosService,
    ExcepcionesNotificacionesService,
    ConfiguracionSlaService,
    CorreosPersonalizadosService,
    NotificacionesCarnetService,
    NotificacionesCarnetRepositoryOracle,
    NotificacionesProgramadasRepository,
    SlaCarnetService,
    CarnetRepositoryOracle,
    CarnetRepositorySqlServer,
  ],
  exports: [NotificacionesCarnetService, SlaCarnetService, ExcepcionesNotificacionesService],
})
export class NotificacionesCarnetModule {}
