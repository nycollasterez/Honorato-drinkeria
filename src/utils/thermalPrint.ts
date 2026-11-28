/**
 * Isola o conteúdo do cupom/relatório térmico diretamente no body (#thermal-print-root)
 * e oculta o #root durante a impressão, garantindo que a altura da página seja
 * exatamente o tamanho do cupom (sem desperdiçar papel da bobina).
 */
export function printThermalElement(elementId: string): void {
  const source = document.getElementById(elementId);
  if (!source) {
    window.print();
    return;
  }

  let printRoot = document.getElementById('thermal-print-root');
  if (!printRoot) {
    printRoot = document.createElement('div');
    printRoot.id = 'thermal-print-root';
    document.body.appendChild(printRoot);
  }

  printRoot.innerHTML = '';
  const clone = source.cloneNode(true) as HTMLElement;
  clone.classList.remove('hidden');
  clone.style.display = 'block';
  printRoot.appendChild(clone);

  document.body.classList.remove('printing-thermal-receipt', 'printing-thermal-report');
  document.body.classList.add('printing-thermal-only');

  const cleanup = () => {
    document.body.classList.remove('printing-thermal-only');
    if (printRoot) {
      printRoot.innerHTML = '';
    }
    window.removeEventListener('afterprint', cleanup);
  };

  window.addEventListener('afterprint', cleanup);

  setTimeout(() => {
    window.print();
  }, 60);
}
