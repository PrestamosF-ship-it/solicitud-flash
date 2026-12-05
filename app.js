(() => {
  const form = document.getElementById('applicationForm');
  const status = document.getElementById('formStatus');
  const submit = document.getElementById('submitBtn');
  document.getElementById('year').textContent = new Date().getFullYear();
  // Modo privado de recepción de documentos firmados.
  // Se activa únicamente con ?modo=documentos-firmados&codigo=...&token=...
  const signedParams = new URLSearchParams(window.location.search);
  const isSignedDocumentsMode = signedParams.get('modo') === 'documentos-firmados';
  const signedCode = signedParams.get('codigo') || '';
  const signedToken = signedParams.get('token') || '';
  const signedPanel = document.getElementById('signedDocumentsPanel');

  if (isSignedDocumentsMode) {
    document.querySelector('.intro')?.setAttribute('hidden', '');
    form.hidden = true;
    signedPanel.hidden = false;
    document.querySelector('.secure').textContent = 'Entrega segura de documentos firmados';
    document.getElementById('signedApplicationCode').value = signedCode;
  }

  const signedContract = document.getElementById('signedContractFile');
  const signedPromissory = document.getElementById('signedPromissoryFile');
  const signedSubmit = document.getElementById('signedDocumentsSubmit');
  const signedStatus = document.getElementById('signedDocumentsStatus');

  function showSignedStatus(message, type) {
    signedStatus.textContent = message;
    signedStatus.className = `form-status show ${type}`;
    signedStatus.scrollIntoView({behavior:'smooth',block:'center'});
  }
  function updateSignedFileName(input, target) {
    const file = input.files?.[0];
    target.textContent = file ? file.name : 'Ningún archivo seleccionado';
  }
  signedContract?.addEventListener('change', () => updateSignedFileName(signedContract, document.getElementById('signedContractName')));
  signedPromissory?.addEventListener('change', () => updateSignedFileName(signedPromissory, document.getElementById('signedPromissoryName')));

  signedSubmit?.addEventListener('click', async () => {
    try {
      if (!signedParams.get('modo')) return;
      if (!signedCode || !signedToken || signedToken.length < 40) {
        throw new Error('El enlace privado está incompleto. Solicita a PRÉSTAMOS FLASH un nuevo enlace.');
      }
      if (!document.getElementById('signedDocsConfirmation').checked) {
        throw new Error('Debes confirmar que los documentos están completos y firmados.');
      }
      const contractFile = signedContract.files?.[0];
      const promissoryFile = signedPromissory.files?.[0];
      if (!contractFile || !promissoryFile) throw new Error('Debes adjuntar el contrato y el pagaré firmados.');
      for (const file of [contractFile, promissoryFile]) {
        if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
          throw new Error('Solo se admiten documentos PDF escaneados. No se aceptan fotografías.');
        }
        if (file.size > 8 * 1024 * 1024) throw new Error(`El archivo ${file.name} supera el máximo de 8 MB.`);
      }
      if (contractFile.size + promissoryFile.size > 16 * 1024 * 1024) {
        throw new Error('El tamaño combinado de los documentos supera 16 MB.');
      }
      const cfg = window.FLASH_CONFIG;
      if (!cfg?.SUPABASE_URL || !cfg?.SUPABASE_PUBLISHABLE_KEY || !cfg?.SIGNED_DOCUMENTS_FUNCTION) {
        throw new Error('La recepción segura todavía no está conectada. Contacta a PRÉSTAMOS FLASH.');
      }
      const data = new FormData();
      data.append('codigo', signedCode);
      data.append('token', signedToken);
      data.append('confirmacion_documentos', 'on');
      data.append('contrato_firmado', contractFile, contractFile.name);
      data.append('pagare_firmado', promissoryFile, promissoryFile.name);
      signedSubmit.disabled = true;
      signedSubmit.querySelector('span').textContent = 'Enviando documentos…';
      const endpoint = `${cfg.SUPABASE_URL.replace(/\/$/,'')}/functions/v1/${cfg.SIGNED_DOCUMENTS_FUNCTION}`;
      const response = await fetch(endpoint, {method:'POST',headers:{apikey:cfg.SUPABASE_PUBLISHABLE_KEY},body:data});
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'No se pudieron recibir los documentos. Inténtalo nuevamente.');
      showSignedStatus(`Documentos recibidos correctamente. Código: ${result.application_code || signedCode}. PRÉSTAMOS FLASH recibirá una notificación por correo.`, 'success');
      signedSubmit.hidden = true;
    } catch (error) {
      showSignedStatus(error.message || 'Ocurrió un error al enviar los documentos.', 'error');
    } finally {
      signedSubmit.disabled = false;
      signedSubmit.querySelector('span').textContent = 'Enviar contrato y pagaré firmados';
    }
  });

  // Reutiliza los datos de la simulación y evita pedir el importe dos veces.
  // Si se abre el formulario directamente, el campo manual permanece disponible.
  const params = new URLSearchParams(window.location.search);
  const simulatedAmount = Number(params.get('monto'));
  const simulatedCurrency = params.get('moneda');
  if (Number.isFinite(simulatedAmount) && simulatedAmount > 0 && ['ARS','BOB','USD'].includes(simulatedCurrency)) {
    const amountField = document.getElementById('amountInputField');
    const summary = document.getElementById('simulationAmount');
    const amountSelect = form.elements.namedItem('moneda');
    const amountInput = form.elements.namedItem('monto_solicitado');
    amountField.hidden = true;
    amountSelect.disabled = true;
    amountInput.disabled = true;
    const addHidden = (name, value) => {
      const input = document.createElement('input');
      input.type = 'hidden'; input.name = name; input.value = String(value ?? '');
      form.appendChild(input);
    };
    addHidden('moneda', simulatedCurrency);
    addHidden('monto_solicitado', simulatedAmount);
    const details = {tipo:params.get('tipo')||'',plan:params.get('plan')||'',interes:params.get('interes')||'',total:params.get('total')||'',cuota:params.get('cuota')||'',cantidad_cuotas:params.get('cantidad_cuotas')||''};
    Object.entries(details).forEach(([key,value])=>addHidden(`simulacion_${key}`,value));
    summary.hidden = false;
    const currencyLabel = simulatedCurrency === 'ARS' ? 'ARS $' : simulatedCurrency === 'BOB' ? 'Bs' : 'USD $';
    summary.innerHTML = `<div style="padding:15px 17px;border:1px solid #b9ddd6;border-radius:12px;background:#f1faf7;color:#174f47"><strong>Importe de tu simulación: ${currencyLabel} ${simulatedAmount.toLocaleString('es-AR')}</strong><div style="margin-top:5px;font-size:13px">Plan: ${details.plan || 'No especificado'}</div><small>Este importe se envía automáticamente; no necesitas ingresarlo otra vez.</small></div>`;
  }

  document.querySelectorAll('input[type="file"]').forEach(input => {
    input.addEventListener('change', () => {
      const label = input.closest('label');
      const name = label?.querySelector('.file-name');
      if (name) name.textContent = input.files?.[0]?.name || 'Ningún archivo seleccionado';
    });
  });
  const incomeStatus = form.elements.situacion_ingresos;
  const incomeFields = document.getElementById('datosIngresos');
  const noIncomeInfo = document.getElementById('sinIngresosInfo');
  const incomeProof = document.getElementById('comprobanteIngresosField');
  function updateApplicantIncome() {
    const hasIncome = incomeStatus.value === 'con_ingresos';
    const noIncome = incomeStatus.value === 'sin_ingresos';
    incomeFields.hidden = !hasIncome;
    noIncomeInfo.hidden = !noIncome;
    incomeProof.hidden = !hasIncome;
    incomeFields.querySelectorAll('input').forEach(el => el.required = hasIncome);
    form.elements.lugar_trabajo.required = hasIncome;
    form.elements.comprobante_ingresos.required = hasIncome;
    if (!hasIncome) form.elements.ingreso_mensual.value = noIncome ? 'Sin ingresos declarados' : '';
  }
  incomeStatus.addEventListener('change', updateApplicantIncome);

  const guarantorSelect = form.elements.tiene_garante;
  const guarantorBox = document.getElementById('datosGarante');
  const guarantorIncomeSelect = form.elements.garante_situacion_ingresos;
  const guarantorIncomeBox = document.getElementById('garanteIngresosInfo');
  const guarantorIncomeProof = document.getElementById('garanteComprobanteIngresosField');
  function updateGuarantorIncome() {
    const hasIncome = guarantorIncomeSelect.value === 'con_ingresos';
    const noIncome = guarantorIncomeSelect.value === 'sin_ingresos';
    guarantorIncomeBox.hidden = !hasIncome;
    guarantorIncomeProof.hidden = !hasIncome;
    form.elements.garante_ingreso_mensual.required = hasIncome;
    form.elements.garante_comprobante_ingresos.required = hasIncome;
    if (!hasIncome) form.elements.garante_ingreso_mensual.value = noIncome ? 'Sin ingresos declarados' : '';
  }
  function updateGuarantor() {
    const active = guarantorSelect.value === 'si';
    guarantorBox.hidden = !active;
    guarantorBox.querySelectorAll('input,select').forEach(el => {
      if (el.name !== 'garante_autorizacion_datos') el.required = active && !['garante_estado_civil','garante_lugar_trabajo','garante_ingreso_mensual','garante_comprobante_ingresos'].includes(el.name);
    });
    form.elements.garante_autorizacion_datos.required = active;
    guarantorIncomeSelect.required = active;
    updateGuarantorIncome();
    if (!active) {
      guarantorBox.querySelectorAll('input[type="file"]').forEach(el => { el.value = ''; });
      guarantorBox.querySelectorAll('.file-name').forEach(el => el.textContent = 'Ningún archivo seleccionado');
    }
  }
  guarantorSelect.addEventListener('change', updateGuarantor);
  guarantorIncomeSelect.addEventListener('change', updateGuarantorIncome);
  updateApplicantIncome();
  updateGuarantor();

  const show = (message, type) => { status.textContent = message; status.className = `form-status show ${type}`; status.scrollIntoView({behavior:'smooth',block:'center'}); };
  const maxBytes = 8 * 1024 * 1024;
  const allowed = ['image/jpeg','image/png','image/webp','application/pdf'];
  const baseRequiredFiles = ['ci_anverso','ci_reverso','selfie_con_ci','foto_domicilio','comprobante_domicilio'];
  const guarantorRequiredFiles = ['garante_ci_anverso','garante_ci_reverso','garante_selfie_con_ci','garante_foto_domicilio','garante_comprobante_domicilio'];
  function validateFiles() {
    const requiredFiles = [...baseRequiredFiles];
    if (form.elements.situacion_ingresos.value === 'con_ingresos') requiredFiles.push('comprobante_ingresos');
    if (form.elements.tiene_garante.value === 'si') {
      requiredFiles.push(...guarantorRequiredFiles);
      if (form.elements.garante_situacion_ingresos.value === 'con_ingresos') requiredFiles.push('garante_comprobante_ingresos');
    }
    for (const name of requiredFiles) {
      const input = form.elements.namedItem(name);
      if (!input?.files?.length) throw new Error(`Falta adjuntar el archivo obligatorio: ${name.replaceAll('_',' ')}.`);
    }
    let total = 0;
    for (const input of form.querySelectorAll('input[type="file"]')) {
      for (const file of input.files) {
        total += file.size;
        if (!allowed.includes(file.type)) throw new Error(`El archivo ${file.name} tiene un formato no permitido.`);
        if (file.size > maxBytes) throw new Error(`El archivo ${file.name} supera el límite de 8 MB.`);
        if (['ci_anverso','ci_reverso','selfie_con_ci','foto_domicilio'].includes(input.name) && !file.type.startsWith('image/')) throw new Error(`${input.name.replaceAll('_',' ')} debe ser una imagen.`);
      }
    }
    if (total > 24 * 1024 * 1024) throw new Error('El tamaño total de los archivos supera 24 MB. Reduce el tamaño de las fotografías e inténtalo de nuevo.');
  }
  form.addEventListener('submit', async event => {
    event.preventDefault(); status.className = 'form-status';
    if (!form.reportValidity()) return;
    try {
      const cfg = window.FLASH_CONFIG;
      if (!cfg?.SUPABASE_URL || cfg.SUPABASE_URL.includes('TU_PROJECT_REF') || !cfg?.SUPABASE_PUBLISHABLE_KEY || cfg.SUPABASE_PUBLISHABLE_KEY.includes('TU_CLAVE')) throw new Error('La página todavía no está conectada a Supabase. Falta completar config.js.');
      if (form.elements.website.value) return;
      validateFiles();
      const dob = new Date(`${form.elements.fecha_nacimiento.value}T00:00:00`);
      const today = new Date(); let age = today.getFullYear() - dob.getFullYear();
      const birthdayPassed = today.getMonth() > dob.getMonth() || (today.getMonth() === dob.getMonth() && today.getDate() >= dob.getDate());
      if (!birthdayPassed) age--;
      if (!Number.isFinite(age) || age < 18) throw new Error('El solicitante debe tener al menos 18 años.');
      const fd = new FormData();
      const payload = {};
      for (const [key,value] of new FormData(form).entries()) if (!(value instanceof File)) payload[key] = value;
      payload.nombre_completo = String(payload.nombre_completo || '').trim();
      if (payload.situacion_ingresos === 'sin_ingresos') payload.ingreso_mensual = 'Sin ingresos declarados';
      if (payload.tiene_garante !== 'si') { for (const key of Object.keys(payload)) if (key.startsWith('garante_')) delete payload[key]; }
      if (payload.garante_situacion_ingresos === 'sin_ingresos') payload.garante_ingreso_mensual = 'Sin ingresos declarados';
      fd.append('payload', JSON.stringify(payload));
      for (const input of form.querySelectorAll('input[type="file"]')) for (const file of input.files) fd.append(input.name, file, file.name);
      submit.disabled = true; submit.querySelector('span').textContent = 'Enviando solicitud…';
      const endpoint = `${cfg.SUPABASE_URL.replace(/\/$/,'')}/functions/v1/${cfg.EDGE_FUNCTION_NAME || 'registrar-solicitud'}`;
      const response = await fetch(endpoint, {method:'POST',headers:{apikey:cfg.SUPABASE_PUBLISHABLE_KEY},body:fd});
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || 'No se pudo registrar la solicitud. Verifica tu conexión e inténtalo nuevamente.');
      form.reset(); document.querySelectorAll('.file-name').forEach(el => el.textContent = 'Ningún archivo seleccionado');
      show(`Tu solicitud fue registrada correctamente. Número de solicitud: ${result.application_code}. Ahora puedes avisarnos por WhatsApp.`, 'success');
      const message = `Hola, acabo de enviar una solicitud de préstamo en PRÉSTAMOS FLASH.\nNúmero de solicitud: ${result.application_code}\nNombre: ${payload.nombre_completo}\nTeléfono: ${payload.telefono}\nLocalidad: ${payload.municipio}, ${payload.departamento}\nImporte solicitado: ${payload.moneda} ${payload.monto_solicitado}`;
      const wa = String(cfg.WHATSAPP_DESTINO || '5493405490506').replace(/\D/g,'');
      const link = document.createElement('a'); link.href = `https://wa.me/${wa}?text=${encodeURIComponent(message)}`; link.target = '_blank'; link.rel = 'noopener'; link.className = 'submit-btn'; link.style.marginTop = '12px'; link.textContent = 'Avisar por WhatsApp'; status.appendChild(link);
    } catch (error) { show(error.message || 'Ocurrió un error al enviar.', 'error'); }
    finally { submit.disabled = false; submit.querySelector('span').textContent = 'Enviar solicitud'; }
  });
})();
