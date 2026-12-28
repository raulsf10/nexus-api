export interface MensajesAutomaticos {
  asignacion: string;
  baja: string;
  frecuencia: string;
}

export interface ConfiguracionMensajes extends MensajesAutomaticos {
  revision: number;
}
