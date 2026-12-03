const contenedorQR = document.getElementById('contenedorQR');
const formulario = document.getElementById('formulario');
const inputLink = document.getElementById('link');
const checkSimplificar = document.getElementById('simplificarQR');
const btnGenerar = document.getElementById('btnGenerar');
const mensajeError = document.getElementById('mensajeError');
const resultadoQR = document.getElementById('resultadoQR');
const infoQR = document.getElementById('infoQR');
const btnDescargar = document.getElementById('btnDescargar');
const btnCopiar = document.getElementById('btnCopiar');
const textoCopiar = document.getElementById('textoCopiar');

const PARAMETROS_RASTREO = new Set([
	'utm_source',
	'utm_medium',
	'utm_campaign',
	'utm_term',
	'utm_content',
	'utm_id',
	'fbclid',
	'gclid',
	'dclid',
	'msclkid',
	'yclid',
	'twclid',
	'mc_cid',
	'mc_eid',
	'igshid',
	'igsh',
	'si',
	'ref_src',
	'ref_url',
	'spm',
]);

const UMBRAL_ACORTADOR = 32;
const cacheEnlacesCortos = new Map();

let textoOriginalActual = '';
let solicitudActualId = 0;

const parsearUrl = (texto) => {
	const candidato = /^https?:\/\//i.test(texto)
		? texto
		: /^www\.[a-z0-9-]+\.[a-z]{2,}/i.test(texto)
			? `https://${texto}`
			: null;

	if (!candidato) return null;

	try {
		const url = new URL(candidato);
		if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
		return url;
	} catch {
		return null;
	}
};

const limpiarUrlLocalmente = (url) => {
	const limpia = new URL(url.toString());

	// Eliminar parámetros de rastreo/analytics innecesarios
	for (const clave of [...limpia.searchParams.keys()]) {
		if (PARAMETROS_RASTREO.has(clave.toLowerCase())) {
			limpia.searchParams.delete(clave);
		}
	}

	const host = limpia.hostname.toLowerCase();

	// Forma corta oficial para videos de YouTube
	if ((host === 'www.youtube.com' || host === 'youtube.com' || host === 'm.youtube.com') && limpia.pathname === '/watch') {
		const videoId = limpia.searchParams.get('v');
		if (videoId) {
			const tiempo = limpia.searchParams.get('t');
			return tiempo ? `https://youtu.be/${videoId}?t=${encodeURIComponent(tiempo)}` : `https://youtu.be/${videoId}`;
		}
	}

	// Forma corta oficial para productos de Amazon
	if (/^(www\.)?amazon\.[a-z.]+$/i.test(host)) {
		const coincidenciaAsin = limpia.pathname.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
		if (coincidenciaAsin) {
			const dominio = host.replace(/^www\./, '');
			return `https://${dominio}/dp/${coincidenciaAsin[1].toUpperCase()}`;
		}
	}

	let resultado = limpia.toString();

	// Quitar barra final innecesaria cuando solo es el dominio raíz
	if (limpia.pathname === '/' && !limpia.search && !limpia.hash && resultado.endsWith('/')) {
		resultado = resultado.slice(0, -1);
	}

	return resultado;
};

const fetchConTimeout = async (url, timeoutMs = 5000) => {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		return await fetch(url, { signal: controller.signal });
	} finally {
		clearTimeout(timer);
	}
};

const acortarEnlaceExterno = async (urlLarga) => {
	if (cacheEnlacesCortos.has(urlLarga)) {
		return cacheEnlacesCortos.get(urlLarga);
	}

	// Proveedor principal: is.gd (HTTPS + CORS abierto)
	try {
		const resp = await fetchConTimeout(
			`https://is.gd/create.php?format=json&url=${encodeURIComponent(urlLarga)}`
		);
		if (resp.ok) {
			const data = await resp.json();
			if (data && typeof data.shorturl === 'string' && data.shorturl.startsWith('http')) {
				cacheEnlacesCortos.set(urlLarga, data.shorturl);
				return data.shorturl;
			}
		}
	} catch {
		// Continúa al proveedor de respaldo
	}

	// Respaldo: da.gd (HTTPS + CORS abierto)
	try {
		const resp = await fetchConTimeout(
			`https://da.gd/s?url=${encodeURIComponent(urlLarga)}`
		);
		if (resp.ok) {
			const texto = (await resp.text()).trim();
			if (texto.startsWith('http')) {
				cacheEnlacesCortos.set(urlLarga, texto);
				return texto;
			}
		}
	} catch {
		// Sin conexión o servicio temporalmente no disponible
	}

	return null;
};

const prepararContenidoQR = async (textoOriginal, simplificar) => {
	if (!simplificar) {
		return {
			contenido: textoOriginal,
			nivel: QRCode.CorrectLevel.M,
			acortado: false,
			limpiado: false,
			esUrl: Boolean(parsearUrl(textoOriginal)),
		};
	}

	const urlParseada = parsearUrl(textoOriginal);
	if (!urlParseada) {
		return {
			contenido: textoOriginal,
			nivel: QRCode.CorrectLevel.L,
			acortado: false,
			limpiado: false,
			esUrl: false,
		};
	}

	const urlLimpia = limpiarUrlLocalmente(urlParseada);
	const limpiado = urlLimpia.length < textoOriginal.length;
	let contenidoFinal = urlLimpia;
	let acortado = false;

	if (urlLimpia.length > UMBRAL_ACORTADOR) {
		const urlCorta = await acortarEnlaceExterno(urlLimpia);
		if (urlCorta && urlCorta.length < urlLimpia.length) {
			contenidoFinal = urlCorta;
			acortado = true;
		}
	}

	return {
		contenido: contenidoFinal,
		nivel: QRCode.CorrectLevel.L,
		acortado,
		limpiado,
		esUrl: true,
	};
};

const renderizarInfoQR = ({ original, final, modulos, simplificar, acortado, limpiado, esUrl }) => {
	infoQR.innerHTML = '';

	const resumen = document.createElement('div');
	resumen.className = 'infoQRResumen';

	const tamanoGrid = modulos ? `${modulos}×${modulos} cuadros` : '';
	const reduccion = original.length > final.length
		? Math.round((1 - final.length / original.length) * 100)
		: 0;

	if (simplificar && (acortado || limpiado)) {
		const etiqueta = acortado ? 'QR simplificado' : 'Enlace limpiado';
		resumen.textContent = `${etiqueta}: ${original.length} → ${final.length} caracteres (-${reduccion}%)${tamanoGrid ? ` · ${tamanoGrid}` : ''}`;
	} else if (simplificar) {
		resumen.textContent = `Modo simple (baja densidad · ${final.length} caracteres${tamanoGrid ? ` · ${tamanoGrid}` : ''})`;
	} else {
		resumen.textContent = `Enlace original (${final.length} caracteres${tamanoGrid ? ` · ${tamanoGrid}` : ''})`;
	}

	infoQR.appendChild(resumen);

	if (esUrl && (acortado || limpiado)) {
		const enlace = document.createElement('a');
		enlace.className = 'infoQREnlace';
		enlace.href = final;
		enlace.target = '_blank';
		enlace.rel = 'noopener noreferrer';
		enlace.textContent = final;
		infoQR.appendChild(enlace);
	}

	infoQR.classList.remove('oculto');
};

const generarCodigoQR = async (valor) => {
	const idSolicitud = ++solicitudActualId;
	const simplificar = checkSimplificar.checked;

	mensajeError.textContent = '';
	textoOriginalActual = valor;

	const necesitaAcortar = simplificar && Boolean(parsearUrl(valor)) && valor.length > UMBRAL_ACORTADOR;
	if (necesitaAcortar) {
		btnGenerar.disabled = true;
		btnGenerar.textContent = 'Simplificando QR...';
	}

	try {
		const resultado = await prepararContenidoQR(valor, simplificar);

		// Ignorar respuestas viejas si el usuario lanzó otra generación mientras tanto
		if (idSolicitud !== solicitudActualId) return;

		contenedorQR.innerHTML = '';
		const instanciaQR = new QRCode(contenedorQR, {
			text: resultado.contenido,
			width: 240,
			height: 240,
			colorDark: '#000000',
			colorLight: '#ffffff',
			correctLevel: resultado.nivel,
		});

		const modulos = instanciaQR?._oQRCode?.getModuleCount?.() || null;

		renderizarInfoQR({
			original: valor,
			final: resultado.contenido,
			modulos,
			simplificar,
			acortado: resultado.acortado,
			limpiado: resultado.limpiado,
			esUrl: resultado.esUrl,
		});

		resultadoQR.classList.remove('oculto');
		textoCopiar.textContent = 'Copiar imagen';
	} finally {
		if (idSolicitud === solicitudActualId) {
			btnGenerar.disabled = false;
			btnGenerar.textContent = 'Generar QR';
		}
	}
};

const construirCanvasConMargen = () => {
	const canvasOrigen = contenedorQR.querySelector('canvas');
	const imgOrigen = contenedorQR.querySelector('img');
	const fuente = canvasOrigen || imgOrigen;

	if (!fuente) {
		return null;
	}

	const tamanoQR = 512;
	const margen = 40;
	const tamanoFinal = tamanoQR + margen * 2;

	const canvasExport = document.createElement('canvas');
	canvasExport.width = tamanoFinal;
	canvasExport.height = tamanoFinal;

	const ctx = canvasExport.getContext('2d');
	ctx.fillStyle = '#ffffff';
	ctx.fillRect(0, 0, tamanoFinal, tamanoFinal);
	ctx.imageSmoothingEnabled = false;
	ctx.drawImage(fuente, margen, margen, tamanoQR, tamanoQR);

	return canvasExport;
};

const generarNombreArchivo = (texto) => {
	const limpio = texto
		.replace(/^https?:\/\//i, '')
		.replace(/^www\./i, '')
		.replace(/[^a-z0-9]+/gi, '-')
		.slice(0, 32)
		.replace(/^-+|-+$/g, '')
		.toLowerCase();

	return limpio ? `qr-${limpio}.png` : 'codigo-qr.png';
};

formulario.addEventListener('submit', (e) => {
	e.preventDefault();
	const valor = inputLink.value.trim();

	if (!valor) {
		mensajeError.textContent = 'Por favor escribe un texto o enlace para generar el código QR.';
		inputLink.focus();
		return;
	}

	generarCodigoQR(valor);
});

checkSimplificar.addEventListener('change', () => {
	const valor = inputLink.value.trim() || textoOriginalActual;
	if (valor && !resultadoQR.classList.contains('oculto')) {
		generarCodigoQR(valor);
	}
});

inputLink.addEventListener('input', () => {
	if (mensajeError.textContent) {
		mensajeError.textContent = '';
	}
});

btnDescargar.addEventListener('click', () => {
	const canvasExport = construirCanvasConMargen();
	if (!canvasExport) return;

	const enlaceDescarga = document.createElement('a');
	enlaceDescarga.href = canvasExport.toDataURL('image/png');
	enlaceDescarga.download = generarNombreArchivo(textoOriginalActual);
	document.body.appendChild(enlaceDescarga);
	enlaceDescarga.click();
	document.body.removeChild(enlaceDescarga);
});

btnCopiar.addEventListener('click', async () => {
	const canvasExport = construirCanvasConMargen();
	if (!canvasExport) return;

	if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
		textoCopiar.textContent = 'No disponible aquí';
		setTimeout(() => {
			textoCopiar.textContent = 'Copiar imagen';
		}, 2000);
		return;
	}

	try {
		const blob = await new Promise((resolve) => canvasExport.toBlob(resolve, 'image/png'));
		await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
		textoCopiar.textContent = '¡Imagen copiada!';
		setTimeout(() => {
			textoCopiar.textContent = 'Copiar imagen';
		}, 2000);
	} catch {
		textoCopiar.textContent = 'No se pudo copiar';
		setTimeout(() => {
			textoCopiar.textContent = 'Copiar imagen';
		}, 2000);
	}
});
