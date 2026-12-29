// node --test scripts/plantillas-solicitudes.test.cjs
// Se usan libros en memoria y repositorios de prueba. No se abre ninguna conexión.
require('reflect-metadata');
require('ts-node/register/transpile-only');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Workbook } = require('exceljs');
const { Reflector } = require('@nestjs/core');
const { CargaMasivaService } = require('../src/modulos/carga-masiva/carga-masiva.service');
const { CargaMasivaController } = require('../src/modulos/carga-masiva/carga-masiva.controller');
const { LectorExcelService } = require('../src/modulos/carga-masiva/lector-excel.service');
const { RequiereModuloGuard } = require('../src/modulos/autenticacion/guardias/requiere-modulo.guard');
const { SolicitudesCarnetService } = require('../src/modulos/solicitudes-carnet/solicitudes-carnet.service');
const { SolicitudesCarnetRepository } = require('../src/modulos/solicitudes-carnet/solicitudes-carnet.repository');
const { NotificacionesSolicitudesService } = require('../src/modulos/solicitudes-carnet/notificaciones-solicitudes.service');

const fila = { idPosicion: 101, idInforme: 5, frecuencia: 'Diario', estatusInstalacion: 'EN INSTALACION' };

function entorno() {
  const escritos = [];
  const repo = {
    obtenerAsignacion: async (p, i) => i === 9 ? null : { activo: i === 7 ? 0 : 1, frecuencia: ' DIARIO ' },
    obtenerEstatusInstalacion: async () => ' en   instalación ',
    asegurarEstatusInstalacionDisponible: async () => {},
    actualizarEstatusInstalacion: async () => escritos.push('estatus'),
  };
  const sla = {
    estaPendiente: async () => false,
    aplica: () => false,
    asegurarDisponible: async () => ({}),
    prepararAsignaciones: async () => [],
    confirmarAsignaciones: async () => {},
  };
  const carga = new CargaMasivaService(
    new LectorExcelService(),
    { obtenerPorSkEmpleado: async () => ({ descripcion: 'Posición de prueba' }) },
    { obtenerPorSkVeo: async () => ({ nombre: 'Informe de prueba' }) },
    repo, {}, { registrarCambio: async () => escritos.push('historial') },
    { enviarCambios: async (cambios) => escritos.push(...cambios) },
    { ejecutarEnTransaccion: async (fn) => fn({}) }, {},
    { obtenerApp: () => ({ cargaMasivaMaxFilas: 2000 }) }, sla,
  );
  return { carga, sla, escritos };
}

async function archivo(filas) {
  const libro = new Workbook();
  const hoja = libro.addWorksheet('Carnet');
  hoja.addRow(['ID POSICIÓN', 'ID INFORME', 'FRECUENCIA DE USO', 'ESTATUS INSTALACION']);
  for (const f of filas) hoja.addRow([f.idPosicion, f.idInforme, f.frecuencia, f.estatusInstalacion]);
  const buffer = Buffer.from(await libro.xlsx.writeBuffer());
  return { buffer, size: buffer.length, originalname: 'prueba.xlsx' };
}

test('La vista previa distingue datos idénticos, frecuencia, estatus, reactivación y alta', async () => {
  const { carga, sla } = entorno();
  const filas = [
    fila,
    { ...fila, idPosicion: 102, frecuencia: 'Semanal' },
    { ...fila, idPosicion: 103, estatusInstalacion: 'INSTALADO' },
    { ...fila, idInforme: 7 },
    { ...fila, idInforme: 9 },
    fila,
    { ...fila, idPosicion: 104, estatusInstalacion: null },
  ];
  const resultado = await carga.validarArchivo('asignacion', (await archivo(filas)).buffer);
  assert.equal(resultado.filasSinCambios, 1);
  assert.equal(resultado.filasInformativas, 3);
  assert.equal(resultado.filasConError, 2);
  assert.equal(resultado.filasValidas, 1);
  assert.deepEqual(resultado.filas.map(f => f.errores.map(e => e.codigo)), [
    [], ['CAMBIO_FRECUENCIA'], ['CAMBIO_ESTATUS'], ['REACTIVACION'], [],
    ['DUPLICADO_EN_ARCHIVO'], ['CAMPO_REQUERIDO'],
  ]);
  assert.equal((await carga.revalidar('asignacion', [fila])).filas[0].estado, 'sin_cambios');
  sla.estaPendiente = async () => true;
  assert.equal((await carga.revalidar('asignacion', [filas[3]])).filas[0].estado, 'sin_cambios');
});

test('Procesar una fila idéntica no modifica el estatus ni genera historial o aviso', async () => {
  const { carga, escritos } = entorno();
  const resultado = await carga.procesar('asignacion', [fila], 'prueba');
  assert.match(resultado.resultados[0].mensaje, /Sin cambios/);
  assert.deepEqual(escritos, []);
});

test('Las solicitudes vuelven a validar el Excel y conservan solo el archivo revisado', async () => {
  const { carga } = entorno();
  const guardadas = [];
  const servicio = new SolicitudesCarnetService({
    crearSolicitud: async (usuario, op, comentario, archivos, filas) => {
      guardadas.push({ archivos, filas });
      return { idSolicitud: 10, idVersion: 20 };
    },
  }, carga, {}, { notificar: async () => undefined });
  const usuario = { usuario: 'prueba', modulos: ['Solicitudes Carnet'] };
  const enviar = (op, excel) => servicio.crear({ operacion: op }, excel, { originalname: 'vobo.pdf' }, usuario);
  await assert.rejects(enviar('asignacion', await archivo([fila])));
  await assert.rejects(enviar('eliminacion', await archivo([{ ...fila, idInforme: 9 }])));
  const corregida = await archivo([{ ...fila, idPosicion: 200, idInforme: 9, frecuencia: 'Mensual', estatusInstalacion: 'INSTALADO' }]);
  await enviar('asignacion', corregida);
  assert.equal(guardadas.length, 1);
  assert.deepEqual(guardadas[0].archivos.archivoSolicitudContenido, corregida.buffer);
  assert.deepEqual(guardadas[0].filas.map(f => [f.idPosicion, f.idInforme, f.frecuencia, f.estatusInstalacion]),
    [[200, 9, 'Mensual', 'INSTALADO']]);
});

test('El permiso de solicitud solo permite validar y corregir, no procesar cargas', () => {
  const guard = new RequiereModuloGuard(new Reflector());
  const permitir = (metodo, modulos) => guard.canActivate({
    getHandler: () => CargaMasivaController.prototype[metodo],
    getClass: () => CargaMasivaController,
    switchToHttp: () => ({ getRequest: () => ({ user: { modulos } }) }),
  });
  for (const metodo of ['validar', 'revalidar', 'procesar']) {
    assert.equal(permitir(metodo, ['Carga Masiva Carnet']), true);
    assert.throws(() => permitir(metodo, []));
    if (metodo === 'procesar') assert.throws(() => permitir(metodo, ['Solicitudes Carnet']));
    else assert.equal(permitir(metodo, ['Solicitudes Carnet']), true);
  }
});

for (const [ids, estadoVersion, estadoFolio] of [
  [[1], 'APROBADA_PARCIAL', 'APROBADA_PARCIAL'],
  [[1, 2], 'APROBADA', 'CERRADA'],
  [[], 'RECHAZADA', 'RECHAZADA'],
]) {
  test('Revisión ' + estadoVersion + ' conserva el resultado y deja el folio ' + estadoFolio, async () => {
    let cabecera, version;
    const aprobadas = [];
    const repo = new SolicitudesCarnetRepository({
      ejecutar: async () => [{ disponibles: 1, disponible: 1 }],
      ejecutarEnTransaccion: async fn => fn(async (sql, valores) => {
        if (sql.includes('SELECT id_fila AS idFila')) return [{ idFila: 1 }, { idFila: 2 }];
        if (sql.includes('OUTPUT INSERTED.id_fila')) aprobadas.push(valores.idFila);
        if (sql.includes('OUTPUT INSERTED.id_version')) version = valores.estado;
        if (sql.includes('usuario_cierre')) {
          assert.match(sql, /fecha_limite_aceptacion = NULL/);
          cabecera = valores;
        }
        return [{}];
      }),
    });
    const resultado = await repo.registrarRevision(3, 4, 'revisor', ids, 'Prueba', async () => {});
    assert.deepEqual(aprobadas, ids);
    assert.equal(resultado, estadoVersion);
    assert.equal(version, estadoVersion);
    assert.equal(cabecera.estado, estadoFolio);
    assert.equal(cabecera.cerrar, estadoFolio === 'CERRADA' ? 1 : 0);
    assert.equal(cabecera.usuarioRevisor, 'revisor');
  });
}

test('Solo el solicitante puede aceptar una parcial abierta y el cierre se registra una sola vez', async () => {
  let estado = 'APROBADA_PARCIAL';
  const repo = new SolicitudesCarnetRepository({
    ejecutar: async (sql, valores) => {
      if (!sql.includes('OUTPUT INSERTED.id_solicitud')) return [{ disponibles: 1, disponible: 1 }];
      if (sql.includes("motivo_cierre='MANUAL'")) {
        assert.doesNotMatch(sql, /@parcial/);
        return [];
      }
      assert.match(sql, /motivo_cierre='SOLICITANTE'/);
      assert.match(sql, /LOWER\(usuario_solicitante\)=LOWER\(@usuario\) AND estado=@parcial/);
      assert.match(sql, /SET estado=@cerrada, fecha_cierre=SYSDATETIME\(\)/);
      if (valores.usuario !== 'autor' || valores.parcial !== estado) return [];
      estado = valores.cerrada;
      return [{ id_solicitud: 8 }];
    },
  });
  const servicio = new SolicitudesCarnetService(repo);
  const autor = { usuario: 'autor', modulos: ['Solicitudes Carnet'] };
  const admin = { usuario: 'admin', modulos: ['Seguimiento Solicitudes Carnet'] };
  await assert.rejects(servicio.cerrar(8, admin), /cerrar manualmente/);
  await assert.rejects(servicio.aceptarParcial(8, admin), /acceso al módulo/);
  await assert.rejects(servicio.aceptarParcial(8, { ...autor, usuario: 'otro' }), /pendiente de aceptación/);
  assert.deepEqual(await servicio.aceptarParcial(8, autor), { estado: 'CERRADA' });
  assert.equal(estado, 'CERRADA');
  await assert.rejects(servicio.aceptarParcial(8, autor), /pendiente de aceptación/);
});

test('El autor puede corregir la parcial en el mismo folio sin repetir filas ya aplicadas', async () => {
  const { carga } = entorno();
  const detalle = {
    idSolicitud: 8, usuarioSolicitante: 'Autor', operacion: 'asignacion', estado: 'APROBADA_PARCIAL',
    versiones: [{ filas: [
      { ...fila, estado: 'APROBADA' },
      { ...fila, estado: 'NO_APROBADA', idInforme: 9 },
    ] }],
  };
  const enviadas = [];
  const servicio = new SolicitudesCarnetService({
    obtenerDetalle: async () => detalle,
    crearNuevaVersion: async (idSolicitud, usuario, comentario, archivos, filas) => {
      enviadas.push(filas);
      return { idSolicitud, idVersion: 22, reapertura: false };
    },
  }, carga, {}, { notificar: async () => undefined });
  const enviar = async (usuario, filas) => servicio.crearNuevaVersion(
    8, { operacion: 'asignacion' }, await archivo(filas), { originalname: 'nuevo.pdf' },
    { usuario, modulos: ['Solicitudes Carnet', 'Seguimiento Solicitudes Carnet'] },
  );
  const corregida = { ...fila, idInforme: 9, frecuencia: 'Mensual' };
  await assert.rejects(enviar('otro', [corregida]), /solicitud propia/);
  await assert.rejects(enviar('autor', [{ ...fila, frecuencia: 'Semanal' }]), /ya aprobados/);
  assert.deepEqual(await enviar('autor', [corregida]), { idSolicitud: 8, idVersion: 22 });
  detalle.estado = 'CERRADA';
  await assert.rejects(enviar('autor', [corregida]), /solicitud propia/);
  assert.equal(enviadas.length, 1);
  assert.deepEqual(enviadas[0].map(f => [f.idInforme, f.frecuencia]), [[9, 'Mensual']]);
});

test('El aviso de aprobación parcial indica las dos opciones del solicitante', async () => {
  const correos = [];
  const avisos = new NotificacionesSolicitudesService(
    {}, { enviarNotificacion: async (...argumentos) => correos.push(argumentos) },
    { obtenerCorreoNotificaciones: () => ({ destinatarioForzado: 'autor@example.org' }) },
    { advertencia() {} }, {}, { permitidos: async ids => ids },
  );
  await avisos.notificar({
    evento: 'parcial', idSolicitud: 8, operacion: 'asignacion', usuarioSolicitante: 'autor',
    filas: [{ idInforme: 5, aprobada: true }, { idInforme: 9, aprobada: false }],
    aprobadas: 1, noAprobadas: 1,
  });
  assert.equal(correos.length, 1);
  assert.doesNotMatch(correos[0][1], /cerrada/i);
  for (const contenido of correos[0].slice(2, 4)) {
    assert.match(contenido, /reabrir el folio/);
    assert.match(contenido, /Aceptar y cerrar/);
  }
});
