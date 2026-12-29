// node --test scripts/mensajes-automaticos.test.cjs
// Pruebas aisladas. Los correos se capturan en memoria.
require('reflect-metadata');
require('ts-node/register/transpile-only');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { ValidationPipe } = require('@nestjs/common');
const {
  GuardarMensajesAutomaticosDto,
} = require('../src/modulos/notificaciones-carnet/dto/guardar-mensajes-automaticos.dto');
const {
  NotificacionesCarnetService,
} = require('../src/modulos/notificaciones-carnet/notificaciones-carnet.service');
const {
  MensajesAutomaticosService,
} = require('../src/modulos/notificaciones-carnet/mensajes-automaticos.service');
const {
  MENSAJES_PREDETERMINADOS,
} = require('../src/modulos/notificaciones-carnet/plantilla-carnet');

const textos = {
  asignacion: 'Asignación <nueva>\nSegundo párrafo',
  baja: 'Baja confirmada & registrada',
  frecuencia: 'Antes {frecuenciaAnterior}, ahora {frecuenciaNueva}.',
};

test('El guardado permite ninguna, una o ambas variables de frecuencia', async () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    transformOptions: { enableImplicitConversion: true },
  });
  const validar = (frecuencia) => pipe.transform(
    { revision: 1, ...textos, frecuencia },
    { type: 'body', metatype: GuardarMensajesAutomaticosDto },
  );
  for (const valido of [
    'La frecuencia de tu informe cambió.',
    'De {frecuenciaAnterior} a Semanal',
    'De Diario a {frecuenciaNueva}',
    'Antes {frecuenciaAnterior}\nAhora {frecuenciaNueva}',
    'a'.repeat(2000),
  ]) {
    assert.equal((await validar(valido)).frecuencia, valido);
  }
  for (const invalido of [
    '',
    ' \n ',
    'a'.repeat(2001),
    '{fecha}',
    'Ahora {frecuenciaNueva',
    'De {frecuenciaAnterior} a {frecuenciaNueva} en {fecha}',
    'De {FrecuenciaAnterior} a {frecuenciaNueva}',
  ]) {
    await assert.rejects(validar(invalido), (error) => error.getStatus() === 400);
  }
});

function entorno(avisos = [], configurados = textos) {
  const correos = [];
  const advertencias = [];
  let lecturas = 0;
  const cfg = {
    remitente: 'nexus@example.invalid',
    destinatariosDefault: ['persona@example.invalid'],
    escalonadosActivos: avisos.length > 0,
    mensajeInicial: 'Aviso a RH',
    reglasSla: [{ idInforme: 7, mensajeUsuario: 'Texto propio del SLA' }],
  };
  const logger = { info() {}, advertencia: (...datos) => advertencias.push(datos) };
  const cola = {
    disponible: async () => true,
    tomarPendiente: async () => avisos.shift(),
    renovarBloqueo: async () => true,
    informesPendientes: async () => [7],
    detallesPendientes: async () => [{ idInforme: 7, idCarnet: '1' }],
    async finalizar() {},
    async cancelarInformes(_, retirados) {
      assert.deepEqual(retirados, []);
    },
    async confirmarInicial() {},
    async confirmarCorreoFinal() {},
    async reintentar(_, mensaje) {
      throw new Error(mensaje);
    },
  };
  const servicio = new NotificacionesCarnetService(
    { obtenerCorreoNotificaciones: () => cfg },
    {
      usuarioPorPosicion: async () => 'Prueba',
      obtenerNumeroEmpleadoPorPosicion: async () => '123',
      identificadoresAsignados: async () => new Map([[7, '1']]),
    },
    {
      obtenerPorSkVeo: async (id) => ({ nombre: 'Informe ' + id }),
      obtenerListadoPorUsuario: async () => [],
    },
    logger,
    cola,
    { estaPendiente: async () => false, async liberarExcluidos() {}, activar: async () => 1 },
    { async actualizarEfectiva() {} },
    { obtenerIds: async () => new Set([99]), permitidos: async (ids) => ids },
    {
      paraEnvio: async () => {
        lecturas++;
        return configurados;
      },
    },
  );
  servicio.transporte = {
    sendMail: async (correo) => {
      correos.push(correo);
      return {};
    },
  };
  return { servicio, correos, advertencias, lecturas: () => lecturas };
}

for (const origen of ['Manual', 'Carga masiva']) {
  test(origen + ' conserva el texto libre y sustituye solo las variables utilizadas', async () => {
    for (const [frecuencia, esperado] of [
      ['La frecuencia de tu informe cambió.', 'La frecuencia de tu informe cambió.'],
      ['Antes era {frecuenciaAnterior}.', 'Antes era Diario.'],
      ['Ahora es {frecuenciaNueva}.', 'Ahora es Semanal.'],
    ]) {
      const { servicio, correos } = entorno([], { ...textos, frecuencia });
      await servicio.enviarCambios([{
        tipo: 'frecuencia',
        idPosicion: 101,
        idInforme: 3,
        usuario: 'Prueba',
        origen,
        frecuenciaAnterior: 'Diario',
        frecuenciaNueva: 'Semanal',
      }]);
      assert.equal(correos.length, 1);
      for (const cuerpo of [correos[0].text, correos[0].html]) {
        assert.ok(cuerpo.includes(esperado));
        assert.doesNotMatch(cuerpo, /\{frecuencia/);
      }
    }
  });

  test(origen + ' usa los mensajes configurados y agrupa cada par de frecuencias', async () => {
    const { servicio, correos, lecturas, advertencias } = entorno();
    const base = { idPosicion: 101, usuario: 'Prueba', origen };
    const frecuencia = {
      ...base,
      tipo: 'frecuencia',
      frecuenciaAnterior: 'Diario',
      frecuenciaNueva: 'Quincenal',
    };
    await servicio.enviarCambios([
      { ...base, tipo: 'asignacion', idInforme: 1 },
      { ...base, tipo: 'asignacion', idInforme: 44322 },
      { ...base, tipo: 'eliminacion', idInforme: 2 },
      { ...frecuencia, idInforme: 3 },
      { ...frecuencia, idInforme: 4 },
      { ...frecuencia, idInforme: 5, frecuenciaAnterior: 'Semanal', frecuenciaNueva: 'Mensual' },
      { ...frecuencia, idInforme: 99 },
    ]);
    assert.deepEqual(advertencias, []);
    assert.equal(lecturas(), 1);
    assert.equal(correos.length, 3);
    const [alta, baja, cambio] = correos;
    assert.ok(alta.text.includes(textos.asignacion));
    assert.match(alta.html, /Asignación &lt;nueva&gt;<br>Segundo párrafo/);
    assert.match(alta.text, /PDI informativo/);
    assert.ok(baja.text.includes(textos.baja));
    assert.match(baja.html, /Baja confirmada &amp; registrada/);
    for (const cuerpo of [cambio.text, cambio.html]) {
      assert.equal(cuerpo.match(/Antes Diario, ahora Quincenal\./g)?.length, 1);
      assert.match(cuerpo, /Antes Semanal, ahora Mensual\./);
      assert.doesNotMatch(cuerpo, /\{frecuencia|Informe 99/);
    }
  });
}

test('La cola distingue la asignación ordinaria, el aviso inicial y el mensaje por informe', async () => {
  const avisos = ['USUARIO', 'INICIAL_SLA', 'USUARIO_SLA'].map((estado) => ({
    estado,
    idPosicion: 101,
    idAviso: estado,
    fechaProgramada: new Date(0),
    correoInicial: 'rh@example.invalid',
    slaMinutos: estado === 'USUARIO' ? null : 30,
  }));
  const { servicio, correos, lecturas, advertencias } = entorno(avisos);
  await servicio.procesarPendientes();
  assert.deepEqual(advertencias, []);
  assert.equal(lecturas(), 1);
  assert.equal(correos.length, 3);
  assert.ok(correos[0].text.includes(textos.asignacion));
  assert.equal(correos[1].to, 'rh@example.invalid');
  assert.match(correos[1].text, /Aviso a RH/);
  assert.match(correos[2].text, /Texto propio del SLA/);
  for (const correo of correos.slice(1)) assert.ok(!correo.text.includes(textos.asignacion));
});

test('Una consulta fallida permite enviar con los textos de respaldo pero no editar datos ficticios', async () => {
  const mensajes = new MensajesAutomaticosService(
    {
      ejecutar: async () => {
        throw new Error('SQL no disponible');
      },
    },
    { advertencia() {} },
  );
  assert.deepEqual(await mensajes.paraEnvio(), MENSAJES_PREDETERMINADOS);
  await assert.rejects(mensajes.consultar(), /SQL no disponible/);
});
