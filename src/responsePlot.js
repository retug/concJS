import { concretePlotPoints, getACICompressiveStressGuide } from './materials.js';

export function strainWindow(material, selected) {
  const values = material.strainData;
  const low = values[0], high = values.at(-1);
  // Several built-in curves have long outer tails at +/-1 and +/-2.
  // Keep the original data and use axis bounds to see the working range.
  const concrete = material.type === 'concrete';
  const min = Math.min(concrete ? -0.004 : -0.006, selected?.x ?? 0);
  const max = Math.max(concrete ? 0 : 0.006, selected?.x ?? 0);
  if (!values.some(x => x !== 0 && x >= min && x <= max) ||
      (low >= min && high <= max)) return null;
  return { min: Math.min(Math.max(low, min), selected?.x ?? 0),
           max: Math.max(Math.min(high, max), selected?.x ?? 0) };
}

const stress = value => value.toLocaleString('en-US', { maximumFractionDigits: 1 });
const strain = value => String(Number(value.toPrecision(5)));
const font = { family: 'system-ui, sans-serif', size: 10 };
const color = '#52697c';
const axis = title => ({
  type: 'linear',
  grid: { color: context => context.tick?.value === 0 ? '#a2b4c2' : '#e8eef3' },
  border: { display: false },
  title: { display: true, text: title, color, font: { ...font, weight: 600 }, padding: 2 },
  ticks: { color, font, maxTicksLimit: 5, maxRotation: 0, padding: 4,
    callback: title === 'Strain' ? strain : stress }
});

export const responseOptions = {
  responsive: true, maintainAspectRatio: false, animation: false,
  layout: { padding: { top: 6, right: 8 } },
  plugins: {
    legend: { display: false },
    tooltip: {
      backgroundColor: '#1f3447', padding: 9, displayColors: false,
      callbacks: {
        title: items => items[0].dataset.label,
        label: item => [stress(item.parsed.y) + ' psi', 'Strain ' + strain(item.parsed.x)]
      }
    }
  },
  scales: { x: axis('Strain'), y: axis('Stress (psi)') }
};

export function renderResponse(chart, material, selected, full) {
  const bounds = strainWindow(material, selected);
  const focus = bounds && !full;
  const range = document.getElementById('chartRange');
  range.hidden = !bounds;
  range.textContent = focus ? 'Full range' : 'Zoom in';
  range.title = focus ? 'Show the full strain range' : 'Focus on small strains';
  document.getElementById('chartMaterialLabel').textContent = material.name;
  const x = chart.options.scales.x;
  x.min = focus ? bounds.min : undefined;
  x.max = focus ? bounds.max : undefined;
  const datasets = [{
    label: material.name,
    data: concretePlotPoints(material),
    borderWidth: 2.4, borderColor: '#116b83', backgroundColor: '#15879c15',
    fill: 'origin', pointRadius: 2.7, pointHoverRadius: 4, pointHitRadius: 8,
    pointBackgroundColor: 'white', pointBorderWidth: 1.6, tension: 0, order: 2
  }];
  const guide = getACICompressiveStressGuide(material);
  const guideLabel = document.getElementById('chartGuide');
  guideLabel.hidden = !guide && !material.whitney;
  if (material.whitney) {
    guideLabel.textContent = `Whitney · α = ${material.whitney.alpha} · β₁ = ${Number(material.whitney.beta1.toFixed(5))}`;
  }
  if (guide) {
    guideLabel.textContent = '0.85 f′c limit  ' + stress(guide.stress) + ' psi';
    datasets.push({
      label: '0.85 f′c limit', data: guide.points, borderColor: '#cd572d',
      pointRadius: 0, pointHoverRadius: 0, borderDash: [5, 4], borderWidth: 1.7, fill: false, order: 1
    });
  }
  const readout = document.getElementById('chartSelected');
  readout.hidden = !selected;
  if (selected) {
    readout.textContent = 'Selected  ' + stress(selected.y) + ' psi  /  strain ' + strain(selected.x);
    datasets.push({
      label: 'Selected point', data: [selected], showLine: false, pointRadius: 5.5,
      backgroundColor: '#ed713e', borderColor: '#fff', borderWidth: 2, order: 0
    });
  }
  chart.canvas.setAttribute('aria-label', material.name + ' stress in psi versus strain' +
    (focus ? ' from ' + strain(bounds.min) + ' to ' + strain(bounds.max) : ', full range'));
  chart.data.datasets = datasets;
  chart.update('none');
}
