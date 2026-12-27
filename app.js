'use strict';

(() => {
  // =========================================================================
  // Constantes e estado inicial
  // =========================================================================
  const STORAGE_KEY = 'planejador-de-cargas:v1';
  const DEFAULT_DATA = {
    truck: { name: 'Caminhão', maxWeightKg: 5000, maxVolumeM3: 30 },
    products: [{ id: 'mesa-inicial', name: 'Mesa', weightKg: 40, volumeM3: 0.25, quantity: 120 }]
  };

  let model = clone(DEFAULT_DATA);
  let isDirty = false;
  let linkedFileHandle = null;
  let toastTimer = null;

  const $ = (selector, scope = document) => scope.querySelector(selector);
  const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];

  const els = {
    status: $('#data-status'),
    statusText: $('#data-status-text'),
    dataDescription: $('#data-description'),
    weightStat: $('#stat-weight'),
    weightStatPct: $('#stat-weight-percent'),
    volumeStat: $('#stat-volume'),
    volumeStatPct: $('#stat-volume-percent'),
    productStat: $('#stat-products'),
    unitsStat: $('#stat-units'),
    weightSubtitle: $('#weight-subtitle'),
    volumeSubtitle: $('#volume-subtitle'),
    weightPercent: $('#weight-percent'),
    volumePercent: $('#volume-percent'),
    weightBar: $('#weight-bar'),
    volumeBar: $('#volume-bar'),
    weightProgress: $('#weight-progress'),
    volumeProgress: $('#volume-progress'),
    weightRemaining: $('#weight-remaining'),
    volumeRemaining: $('#volume-remaining'),
    capacityAlert: $('#capacity-alert'),
    truckName: $('#truck-name'),
    truckDescription: $('#truck-description'),
    truckWeight: $('#truck-weight'),
    truckVolume: $('#truck-volume'),
    productList: $('#product-list'),
    simulatorProduct: $('#simulator-product'),
    simulatorResult: $('#simulator-result'),
    simulatorNote: $('#simulator-note'),
    csvInput: $('#csv-input'),
    toastRegion: $('#toast-region')
  };

  // =========================================================================
  // Utilitários
  // =========================================================================
  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function makeId() {
    if (window.crypto?.randomUUID) return window.crypto.randomUUID();
    return `item-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  function number(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    const parsed = Number(String(value ?? '').trim().replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function fmt(value, maxDecimals = 2) {
    return new Intl.NumberFormat('pt-BR', { maximumFractionDigits: maxDecimals })
      .format(Number.isFinite(value) ? value : 0);
  }

  const fmtKg = value => `${fmt(value)} kg`;
  const fmtM3 = value => `${fmt(value, 3)} m³`;

  function escapeHTML(value) {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return String(value ?? '').replace(/[&<>"']/g, char => map[char]);
  }

  function showToast(message, type = 'success') {
    const toast = document.createElement('div');
    toast.className = `toast${type === 'error' ? ' error' : ''}`;
    toast.textContent = message;
    els.toastRegion.replaceChildren(toast);
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.remove(), 3600);
  }

  function setDataStatus(message, state = 'saved') {
    els.statusText.textContent = message;
    els.status.dataset.state = state;

    const dot = $('.status-dot', els.status);
    if (!dot) return;

    const styles = {
      dirty: { bg: '#e4a044', shadow: '0 0 0 3px rgba(228,160,68,.13)' },
      error: { bg: '#d85c61', shadow: '0 0 0 3px rgba(216,92,97,.13)' },
      saved: { bg: '#16a783', shadow: '0 0 0 3px rgba(22,167,131,.12)' }
    };
    const current = styles[state] || styles.saved;
    dot.style.background = current.bg;
    dot.style.boxShadow = current.shadow;
  }

  // =========================================================================
  // Validação e cálculos
  // =========================================================================
  function normalizeModel(data) {
    if (!data || typeof data !== 'object' || !data.truck || !Array.isArray(data.products)) {
      throw new Error('Estrutura de dados inválida.');
    }

    const truck = {
      name: String(data.truck.name || 'Caminhão').trim().slice(0, 60) || 'Caminhão',
      maxWeightKg: number(data.truck.maxWeightKg),
      maxVolumeM3: number(data.truck.maxVolumeM3)
    };
    if (truck.maxWeightKg <= 0 || truck.maxVolumeM3 <= 0) {
      throw new Error('As capacidades do veículo precisam ser maiores que zero.');
    }

    const products = data.products.map(product => {
      const item = {
        id: String(product.id || makeId()),
        name: String(product.name || '').trim().slice(0, 60),
        weightKg: number(product.weightKg),
        volumeM3: number(product.volumeM3),
        quantity: number(product.quantity)
      };
      const valid = item.name && item.weightKg > 0 && item.volumeM3 > 0 &&
        item.quantity >= 0 && Number.isInteger(item.quantity);
      if (!valid) throw new Error('Há produto com nome, peso, volume ou quantidade inválidos.');
      return item;
    });

    if (new Set(products.map(p => p.id)).size !== products.length) {
      throw new Error('Existem identificadores duplicados nos produtos.');
    }
    return { truck, products };
  }

  function calculate() {
    const totalWeight = model.products.reduce((sum, item) => sum + item.weightKg * item.quantity, 0);
    const totalVolume = model.products.reduce((sum, item) => sum + item.volumeM3 * item.quantity, 0);
    const totalUnits = model.products.reduce((sum, item) => sum + item.quantity, 0);
    const weightRatio = totalWeight / model.truck.maxWeightKg;
    const volumeRatio = totalVolume / model.truck.maxVolumeM3;

    return {
      totalWeight,
      totalVolume,
      totalUnits,
      weightRatio,
      volumeRatio,
      weightPercent: weightRatio * 100,
      volumePercent: volumeRatio * 100,
      remainingWeight: model.truck.maxWeightKg - totalWeight,
      remainingVolume: model.truck.maxVolumeM3 - totalVolume,
      exceededWeight: totalWeight > model.truck.maxWeightKg,
      exceededVolume: totalVolume > model.truck.maxVolumeM3
    };
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ model, isDirty }));
      return true;
    } catch (error) {
      console.error('Não foi possível salvar no armazenamento local:', error);
      setDataStatus('Falha no armazenamento local', 'error');
      return false;
    }
  }

  function commit(message = 'Alterações salvas neste navegador.', notify = true) {
    isDirty = true;
    persist();
    render();
    setDataStatus('Alterações locais pendentes', 'dirty');
    els.dataDescription.textContent =
      'Há alterações salvas neste navegador que ainda precisam ser exportadas ou gravadas na planilha vinculada.';
    if (notify && message) showToast(message);
  }

  function setClean(message) {
    isDirty = false;
    persist();
    setDataStatus(message, 'saved');
    els.dataDescription.textContent = linkedFileHandle
      ? 'Planilha vinculada nesta sessão. Use “Exportar CSV” ou salve para gravar os dados atualizados.'
      : 'Os dados estão salvos neste navegador. Exporte o CSV para atualizar a planilha no computador.';
  }

  // =========================================================================
  // Renderização
  // =========================================================================
  function setProgress(fill, progress, ratio) {
    const pct = Math.max(0, Math.min(100, ratio * 100));
    fill.style.width = `${pct}%`;
    fill.classList.toggle('is-warning', ratio >= 0.85 && ratio <= 1);
    fill.classList.toggle('is-danger', ratio > 1);
    progress.setAttribute('aria-valuenow', String(Math.round(pct)));
    progress.setAttribute('aria-valuetext', `${fmt(ratio * 100, 1)}% utilizado`);
  }

  function renderStats(metrics) {
    els.weightStat.textContent = fmtKg(metrics.totalWeight);
    els.weightStatPct.textContent = `${fmt(metrics.weightPercent, 1)}%`;
    els.volumeStat.textContent = fmtM3(metrics.totalVolume);
    els.volumeStatPct.textContent = `${fmt(metrics.volumePercent, 1)}%`;
    els.productStat.textContent = fmt(model.products.length, 0);
    els.unitsStat.textContent = fmt(metrics.totalUnits, 0);

    els.weightSubtitle.textContent = `${fmtKg(metrics.totalWeight)} de ${fmtKg(model.truck.maxWeightKg)}`;
    els.volumeSubtitle.textContent = `${fmtM3(metrics.totalVolume)} de ${fmtM3(model.truck.maxVolumeM3)}`;
    els.weightPercent.textContent = `${fmt(metrics.weightPercent, 1)}%`;
    els.volumePercent.textContent = `${fmt(metrics.volumePercent, 1)}%`;

    setProgress(els.weightBar, els.weightProgress, metrics.weightRatio);
    setProgress(els.volumeBar, els.volumeProgress, metrics.volumeRatio);

    els.weightRemaining.textContent = metrics.remainingWeight >= 0
      ? `${fmtKg(metrics.remainingWeight)} disponíveis`
      : `${fmtKg(Math.abs(metrics.remainingWeight))} acima do limite`;
    els.volumeRemaining.textContent = metrics.remainingVolume >= 0
      ? `${fmtM3(metrics.remainingVolume)} disponíveis`
      : `${fmtM3(Math.abs(metrics.remainingVolume))} acima do limite`;

    if (metrics.exceededWeight || metrics.exceededVolume) {
      const parts = [];
      if (metrics.exceededWeight) parts.push(`peso excedido em ${fmtKg(Math.abs(metrics.remainingWeight))}`);
      if (metrics.exceededVolume) parts.push(`volume excedido em ${fmtM3(Math.abs(metrics.remainingVolume))}`);
      els.capacityAlert.hidden = false;
      els.capacityAlert.className = 'capacity-alert';
      els.capacityAlert.textContent = `⚠ Atenção: ${parts.join(' e ')}. Reduza as quantidades ou ajuste a configuração do veículo.`;
    } else if (metrics.weightRatio >= 0.85 || metrics.volumeRatio >= 0.85) {
      const near = [];
      if (metrics.weightRatio >= 0.85) near.push('peso');
      if (metrics.volumeRatio >= 0.85) near.push('volume');
      els.capacityAlert.hidden = false;
      els.capacityAlert.className = 'capacity-alert warning';
      els.capacityAlert.textContent = `Atenção: a ocupação de ${near.join(' e ')} está próxima do limite. Revise a distribuição antes do carregamento.`;
    } else {
      els.capacityAlert.hidden = true;
    }
  }

  function renderTruck() {
    const count = model.products.length;
    els.truckName.textContent = model.truck.name;
    els.truckDescription.textContent = `${count} ${count === 1 ? 'tipo de produto' : 'tipos de produto'} no planejamento`;
    els.truckWeight.textContent = fmtKg(model.truck.maxWeightKg);
    els.truckVolume.textContent = fmtM3(model.truck.maxVolumeM3);
  }

  function renderProducts() {
    if (!model.products.length) {
      els.productList.innerHTML = `
        <div class="product-empty">
          <span class="empty-icon" aria-hidden="true">＋</span>
          <strong>Nenhum produto cadastrado</strong>
          <p>Adicione o primeiro produto para começar a planejar sua carga.</p>
          <button class="button button-primary" type="button" data-action="add-product">Adicionar produto</button>
        </div>`;
      return;
    }

    els.productList.innerHTML = model.products.map(product => {
      const weight = product.weightKg * product.quantity;
      const volume = product.volumeM3 * product.quantity;
      const initial = escapeHTML(product.name.trim().charAt(0) || 'P');
      const name = escapeHTML(product.name);
      const id = escapeHTML(product.id);

      return `
        <article class="product-card" data-product-card="${id}">
          <div class="product-card-top">
            <div class="product-ident">
              <span class="product-avatar" aria-hidden="true">${initial}</span>
              <div class="product-title">
                <h3>${name}</h3>
                <p>${fmt(product.weightKg)} kg · ${fmt(product.volumeM3, 3)} m³ por unidade</p>
              </div>
            </div>
            <div class="product-menu">
              <button type="button" data-action="edit-product" data-id="${id}" aria-label="Editar ${name}" title="Editar">✎</button>
              <button class="delete-action" type="button" data-action="delete-product" data-id="${id}" aria-label="Excluir ${name}" title="Excluir">⌫</button>
            </div>
          </div>
          <div class="product-quantity-row">
            <span class="quantity-caption">Quantidade na carga</span>
            <div class="quantity-stepper">
              <button type="button" data-action="decrease" data-id="${id}" aria-label="Diminuir quantidade de ${name}" ${product.quantity === 0 ? 'disabled' : ''}>−</button>
              <output aria-label="Quantidade de ${name}">${fmt(product.quantity, 0)}</output>
              <button type="button" data-action="increase" data-id="${id}" aria-label="Aumentar quantidade de ${name}" ${product.quantity >= 1000000 ? 'disabled' : ''}>+</button>
            </div>
          </div>
          <div class="product-metrics">
            <div><span>Peso total</span><strong>${fmtKg(weight)}</strong></div>
            <div><span>Volume total</span><strong>${fmtM3(volume)}</strong></div>
          </div>
        </article>`;
    }).join('');
  }

  function renderSimulator() {
    const previous = els.simulatorProduct.value;
    if (!model.products.length) {
      els.simulatorProduct.innerHTML = '<option value="">Cadastre um produto primeiro</option>';
      els.simulatorProduct.disabled = true;
      els.simulatorResult.textContent = '0';
      els.simulatorNote.textContent = 'Adicione um produto para liberar a simulação.';
      return;
    }

    els.simulatorProduct.disabled = false;
    els.simulatorProduct.innerHTML = model.products
      .map(p => `<option value="${escapeHTML(p.id)}">${escapeHTML(p.name)}</option>`)
      .join('');
    if (model.products.some(p => p.id === previous)) els.simulatorProduct.value = previous;
    updateSimulator();
  }

  function updateSimulator() {
    const product = model.products.find(p => p.id === els.simulatorProduct.value) || model.products[0];
    if (!product) return;

    const metrics = calculate();
    const byWeight = Math.floor(Math.max(0, metrics.remainingWeight) / product.weightKg + 1e-9);
    const byVolume = Math.floor(Math.max(0, metrics.remainingVolume) / product.volumeM3 + 1e-9);
    const possible = Math.min(byWeight, byVolume);

    els.simulatorResult.textContent = fmt(possible, 0);
    if (metrics.exceededWeight || metrics.exceededVolume) {
      els.simulatorNote.textContent = 'A carga já ultrapassa um limite. Reduza os itens antes de adicionar mais.';
    } else if (possible === 0) {
      els.simulatorNote.textContent = 'Não há espaço disponível para unidades adicionais deste produto.';
    } else {
      const limiter = byWeight < byVolume ? 'peso' : byVolume < byWeight ? 'volume' : 'peso e volume';
      els.simulatorNote.textContent = `Limitado pela capacidade de ${limiter}. Considera a carga atual.`;
    }
  }

  function render() {
    const metrics = calculate();
    renderStats(metrics);
    renderTruck();
    renderProducts();
    renderSimulator();
  }

  // =========================================================================
  // Importação e exportação CSV (separador ;)
  // =========================================================================
  function parseCSV(text) {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    const input = String(text).replace(/^\uFEFF/, '');

    for (let i = 0; i < input.length; i += 1) {
      const char = input[i];
      if (quoted) {
        if (char === '"' && input[i + 1] === '"') { field += '"'; i += 1; }
        else if (char === '"') quoted = false;
        else field += char;
      } else if (char === '"') {
        quoted = true;
      } else if (char === ';') {
        row.push(field);
        field = '';
      } else if (char === '\n') {
        row.push(field.replace(/\r$/, ''));
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += char;
      }
    }
    if (field.length || row.length) {
      row.push(field.replace(/\r$/, ''));
      rows.push(row);
    }
    return rows.filter(line => line.some(value => String(value).trim() !== ''));
  }

  function parseDatabaseCSV(text) {
    const rows = parseCSV(text);
    if (rows.length < 2) throw new Error('O arquivo CSV está vazio ou não possui registros.');

    const header = rows[0].map(v => v.trim().toUpperCase());
    if (header[0] !== 'SEPARADOR' || header[1] !== 'CATEGORIA' || header[2] !== 'ITEM') {
      throw new Error('Formato não reconhecido. Use a planilha do Planejador de Cargas com separador ponto e vírgula.');
    }

    let truckName = 'Caminhão';
    let maxWeightKg = 0;
    let maxVolumeM3 = 0;
    const productsByName = new Map();

    const getProduct = name => {
      const cleanName = String(name || '').trim();
      if (!cleanName) return null;
      const key = cleanName.toLocaleLowerCase('pt-BR');
      if (!productsByName.has(key)) {
        productsByName.set(key, { id: makeId(), name: cleanName, weightKg: 0, volumeM3: 0, quantity: 0 });
      }
      return productsByName.get(key);
    };

    rows.slice(1).forEach(([section = '', category = '', item = '', value = '']) => {
      const s = section.trim().toLocaleUpperCase('pt-BR');
      const c = category.trim();
      const cUpper = c.toLocaleUpperCase('pt-BR');
      const i = item.trim();
      const u = i.toLocaleUpperCase('pt-BR');
      const v = number(value);

      if (s === 'DADOS FIXOS' && cUpper === 'CAMINHÃO') {
        if (u.includes('CAPACIDADE MÁXIMA DE PESO')) maxWeightKg = v;
        else if (u.includes('CAPACIDADE MÁXIMA DE VOLUME')) maxVolumeM3 = v;
        else if (u === 'IDENTIFICAÇÃO DO VEÍCULO' && value.trim()) truckName = value.trim();
        else if (u === 'CAMINHÃO' && c) truckName = 'Caminhão';
      } else if (s === 'DADOS FIXOS' && c && !['INDICADORES DE OCUPAÇÃO', 'PAINEL DE DECISÃO'].includes(cUpper)) {
        if (u === cUpper) getProduct(c);
        else if (u.includes('PESO DE 1 UNIDADE')) { const p = getProduct(c); if (p) p.weightKg = v; }
        else if (u.includes('VOLUME DE 1 UNIDADE')) { const p = getProduct(c); if (p) p.volumeM3 = v; }
      } else if (s === 'PAINEL DE DECISÃO') {
        if (c && u === 'QUANTIDADE') {
          const p = getProduct(c);
          if (p) p.quantity = v;
        } else if (u.startsWith('QUANTIDADE DE ') && u.endsWith(' A CARREGAR')) {
          const productName = i.slice('QUANTIDADE DE '.length, -' A CARREGAR'.length);
          let p = productsByName.get(productName.toLocaleLowerCase('pt-BR'));
          if (!p && productName.endsWith('S')) p = productsByName.get(productName.slice(0, -1).toLocaleLowerCase('pt-BR'));
          if (!p && !c && productsByName.size === 1) p = [...productsByName.values()][0];
          if (!p) p = getProduct(productName);
          if (p) p.quantity = v;
        }
      }
    });

    if (!maxWeightKg || !maxVolumeM3) {
      throw new Error('A planilha precisa informar a capacidade máxima de peso e de volume do caminhão.');
    }

    const products = [...productsByName.values()];
    if (!products.length) throw new Error('Nenhum produto foi encontrado na planilha.');

    products.forEach(product => {
      if (product.weightKg <= 0 || product.volumeM3 <= 0) {
        throw new Error(`O produto “${product.name}” precisa ter peso e volume por unidade maiores que zero.`);
      }
    });

    return normalizeModel({ truck: { name: truckName, maxWeightKg, maxVolumeM3 }, products });
  }

  function csvCell(value) {
    const raw = String(value ?? '');
    return /[;"\r\n]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw;
  }

  function makeCSV() {
    const metrics = calculate();
    const rows = [
      ['SEPARADOR', 'CATEGORIA', 'ITEM', 'VALOR'],
      ['DADOS FIXOS', 'CAMINHÃO', 'CAMINHÃO', ''],
      ['DADOS FIXOS', 'CAMINHÃO', 'IDENTIFICAÇÃO DO VEÍCULO', model.truck.name],
      ['DADOS FIXOS', 'CAMINHÃO', 'CAPACIDADE MÁXIMA DE PESO', model.truck.maxWeightKg],
      ['DADOS FIXOS', 'CAMINHÃO', 'CAPACIDADE MÁXIMA DE VOLUME', model.truck.maxVolumeM3]
    ];

    model.products.forEach(product => {
      rows.push(['DADOS FIXOS', product.name, product.name, '']);
      rows.push(['DADOS FIXOS', product.name, 'PESO DE 1 UNIDADE', product.weightKg]);
      rows.push(['DADOS FIXOS', product.name, 'VOLUME DE 1 UNIDADE', product.volumeM3]);
      rows.push(['PAINEL DE DECISÃO', product.name, 'QUANTIDADE', product.quantity]);
    });

    rows.push(['INDICADORES DE OCUPAÇÃO', '', 'PESO TOTAL DA CARGA', metrics.totalWeight]);
    rows.push(['INDICADORES DE OCUPAÇÃO', '', 'VOLUME TOTAL DA CARGA', metrics.totalVolume]);
    rows.push(['INDICADORES DE OCUPAÇÃO', '', '% DE OCUPAÇÃO DE PESO', metrics.weightRatio]);
    rows.push(['INDICADORES DE OCUPAÇÃO', '', '% DE OCUPAÇÃO DE VOLUME', metrics.volumeRatio]);

    return '\uFEFF' + rows.map(row => row.map(csvCell).join(';')).join('\r\n');
  }

  async function downloadCSV() {
    const blob = new Blob([makeCSV()], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `planejador-de-cargas-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.append(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setClean('CSV exportado com sucesso');
    showToast('Arquivo CSV exportado. Use-o para atualizar sua planilha.');
  }

  async function saveToLinkedFile() {
    if (!linkedFileHandle) return downloadCSV();
    try {
      let permission = await linkedFileHandle.queryPermission({ mode: 'readwrite' });
      if (permission !== 'granted') permission = await linkedFileHandle.requestPermission({ mode: 'readwrite' });
      if (permission !== 'granted') throw new Error('Permissão para gravar no arquivo não concedida.');

      const writable = await linkedFileHandle.createWritable();
      await writable.write(makeCSV());
      await writable.close();
      setClean('Planilha vinculada atualizada');
      showToast('Planilha atualizada com sucesso.');
    } catch (error) {
      console.error(error);
      showToast(error.message || 'Não foi possível gravar na planilha vinculada.', 'error');
    }
  }

  async function linkCSV() {
    if (typeof window.showOpenFilePicker !== 'function') {
      showToast('Vincular diretamente não está disponível neste navegador. Use Importar CSV e Exportar CSV.', 'error');
      return;
    }
    try {
      const [handle] = await window.showOpenFilePicker({
        multiple: false,
        excludeAcceptAllOption: true,
        types: [{ description: 'Planilha CSV', accept: { 'text/csv': ['.csv'] } }]
      });
      const file = await handle.getFile();
      model = parseDatabaseCSV(await file.text());
      linkedFileHandle = handle;
      isDirty = false;
      persist();
      render();
      setDataStatus('Planilha vinculada', 'saved');
      els.dataDescription.textContent =
        `Arquivo “${file.name}” vinculado nesta sessão. As próximas gravações poderão atualizar esse CSV diretamente.`;
      showToast('Planilha carregada e vinculada.');
    } catch (error) {
      if (error?.name === 'AbortError') return;
      console.error(error);
      showToast(error.message || 'Não foi possível vincular essa planilha.', 'error');
    }
  }

  async function importSelectedFile(file) {
    if (!file) return;
    try {
      model = parseDatabaseCSV(await file.text());
      linkedFileHandle = null;
      commit('Planilha importada e carregada no planejador.');
      els.dataDescription.textContent =
        `Dados importados de “${file.name}”. Exporte o CSV após fazer alterações para atualizar o arquivo original.`;
    } catch (error) {
      console.error(error);
      showToast(error.message || 'Não foi possível importar o arquivo.', 'error');
    } finally {
      els.csvInput.value = '';
    }
  }

  // =========================================================================
  // Modais e ações
  // =========================================================================
  function openProductDialog(product = null) {
    const dialog = $('#product-dialog');
    $('#product-dialog-title').textContent = product ? 'Editar produto' : 'Adicionar produto';
    $('#product-id').value = product ? product.id : '';
    $('#product-name').value = product ? product.name : '';
    $('#product-weight').value = product ? product.weightKg : '';
    $('#product-volume').value = product ? product.volumeM3 : '';
    $('#product-quantity').value = product ? product.quantity : 0;
    $('#product-error').hidden = true;
    dialog.showModal();
    window.setTimeout(() => $('#product-name').focus(), 30);
  }

  function openTruckDialog() {
    $('#truck-form-name').value = model.truck.name;
    $('#truck-form-weight').value = model.truck.maxWeightKg;
    $('#truck-form-volume').value = model.truck.maxVolumeM3;
    $('#truck-error').hidden = true;
    $('#truck-dialog').showModal();
    window.setTimeout(() => $('#truck-form-name').focus(), 30);
  }

  function showFormError(element, message) {
    element.textContent = message;
    element.hidden = false;
  }

  function handleProductSubmit(event) {
    event.preventDefault();
    const error = $('#product-error');
    const id = $('#product-id').value;
    const name = $('#product-name').value.trim();
    const weightKg = number($('#product-weight').value);
    const volumeM3 = number($('#product-volume').value);
    const quantity = number($('#product-quantity').value);

    if (!name) return showFormError(error, 'Informe o nome do produto.');
    if (weightKg <= 0 || volumeM3 <= 0) return showFormError(error, 'Peso e volume por unidade precisam ser maiores que zero.');
    if (quantity < 0 || !Number.isInteger(quantity) || quantity > 1000000) {
      return showFormError(error, 'A quantidade deve ser um número inteiro entre 0 e 1.000.000.');
    }

    const duplicate = model.products.some(
      p => p.name.toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR') && p.id !== id
    );
    if (duplicate) return showFormError(error, 'Já existe um produto com esse nome.');

    const product = { id: id || makeId(), name, weightKg, volumeM3, quantity };
    model.products = id
      ? model.products.map(p => (p.id === id ? product : p))
      : [...model.products, product];

    $('#product-dialog').close();
    commit(id ? 'Produto atualizado.' : 'Produto adicionado à carga.');
  }

  function handleTruckSubmit(event) {
    event.preventDefault();
    const error = $('#truck-error');
    const name = $('#truck-form-name').value.trim();
    const maxWeightKg = number($('#truck-form-weight').value);
    const maxVolumeM3 = number($('#truck-form-volume').value);

    if (!name) return showFormError(error, 'Informe a identificação do veículo.');
    if (maxWeightKg <= 0 || maxVolumeM3 <= 0) return showFormError(error, 'As capacidades precisam ser maiores que zero.');

    model.truck = { name, maxWeightKg, maxVolumeM3 };
    $('#truck-dialog').close();
    commit('Configuração do veículo atualizada.');
  }

  function deleteProduct(id) {
    const product = model.products.find(p => p.id === id);
    if (!product) return;
    if (!window.confirm(`Excluir “${product.name}” do planejamento? Essa ação não pode ser desfeita.`)) return;
    model.products = model.products.filter(p => p.id !== id);
    commit('Produto excluído do planejamento.');
  }

  function changeQuantity(id, delta) {
    const product = model.products.find(p => p.id === id);
    if (!product) return;
    const next = product.quantity + delta;
    if (next < 0 || next > 1000000) return;
    product.quantity = next;
    commit('', false);
  }

  function handleClick(event) {
    const closeButton = event.target.closest('[data-close]');
    if (closeButton) {
      document.getElementById(closeButton.dataset.close)?.close();
      return;
    }

    const actionButton = event.target.closest('[data-action]');
    if (!actionButton) return;

    const { action, id } = actionButton.dataset;
    if (action === 'add-product') openProductDialog();
    if (action === 'edit-product') {
      const product = model.products.find(p => p.id === id);
      if (product) openProductDialog(product);
    }
    if (action === 'delete-product') deleteProduct(id);
    if (action === 'increase') changeQuantity(id, 1);
    if (action === 'decrease') changeQuantity(id, -1);
  }

  // =========================================================================
  // Inicialização e carregamento
  // =========================================================================
  function observeNavigation() {
    const sections = ['inicio', 'produtos', 'veiculo', 'dados']
      .map(id => document.getElementById(id))
      .filter(Boolean);
    if (!('IntersectionObserver' in window)) return;

    const observer = new IntersectionObserver(entries => {
      const visible = entries
        .filter(entry => entry.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (!visible) return;
      const id = visible.target.id;
      $$('[data-nav]').forEach(link => link.classList.toggle('active', link.dataset.nav === id));
    }, { rootMargin: '-20% 0px -62% 0px', threshold: [0, 0.15, 0.35, 0.6] });

    sections.forEach(section => observer.observe(section));
  }

  async function loadInitialData() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        model = normalizeModel(parsed.model);
        isDirty = Boolean(parsed.isDirty);
        render();
        if (isDirty) {
          setDataStatus('Alterações locais pendentes', 'dirty');
          els.dataDescription.textContent =
            'Planejamento recuperado do armazenamento local. Exporte o CSV para atualizar a planilha.';
        } else {
          setDataStatus('Dados salvos neste navegador', 'saved');
          els.dataDescription.textContent = 'Os dados do último planejamento foram recuperados deste navegador.';
        }
        return;
      }
    } catch (error) {
      console.warn('Dados locais inválidos; será carregada a planilha de origem.', error);
      localStorage.removeItem(STORAGE_KEY);
    }

    try {
      const response = await fetch('./data/base.csv', { cache: 'no-store' });
      if (!response.ok) throw new Error('Não foi possível carregar o CSV da pasta data.');
      model = parseDatabaseCSV(await response.text());
      render();
      setDataStatus('Planilha original carregada', 'saved');
      els.dataDescription.textContent = 'Dados carregados do arquivo data/base.csv incluído no projeto.';
    } catch (error) {
      console.info('Abertura direta ou sem servidor local: usando os dados iniciais da planilha.', error);
      model = clone(DEFAULT_DATA);
      render();
      setDataStatus('Dados iniciais carregados', 'saved');
      els.dataDescription.textContent =
        'Base inicial reproduzida da planilha enviada. Importe o CSV para substituir os dados ou exporte para salvar as alterações.';
    }
  }

  function setDateLabel() {
    const now = new Date();
    const formatted = new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }).format(now);
    $('#today-label').textContent = formatted.charAt(0).toLocaleUpperCase('pt-BR') + formatted.slice(1);
  }

  function init() {
    setDateLabel();
    observeNavigation();

    document.addEventListener('click', handleClick);
    $('#product-form').addEventListener('submit', handleProductSubmit);
    $('#truck-form').addEventListener('submit', handleTruckSubmit);
    $('#edit-truck-button').addEventListener('click', openTruckDialog);
    $('#edit-truck-text').addEventListener('click', openTruckDialog);
    $('#export-button').addEventListener('click', saveToLinkedFile);
    $('#data-export-button').addEventListener('click', downloadCSV);
    $('#import-button').addEventListener('click', () => els.csvInput.click());
    $('#data-import-button').addEventListener('click', () => els.csvInput.click());
    $('#link-csv-button').addEventListener('click', linkCSV);
    els.csvInput.addEventListener('change', event => importSelectedFile(event.target.files?.[0]));
    els.simulatorProduct.addEventListener('change', updateSimulator);

    $$('.modal').forEach(dialog => {
      dialog.addEventListener('click', event => {
        if (event.target === dialog) dialog.close();
      });
    });

    loadInitialData();
  }

  init();
})();