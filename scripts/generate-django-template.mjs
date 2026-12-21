import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BUNDLE_TAG = `<script defer src="{% static 'concgui/concgui.bundle.js' %}?v={{ concrete_build }}"></script>`;

export function convertIndexToDjangoTemplate(source) {
  let html = source.replace(/\r\n/g, '\n').trimStart();

  html = html.replace(
    /\s*<link\s+rel="icon"\s+type="image\/svg\+xml"\s+href="\/vite\.svg"\s*\/?>/,
    `\n    <link rel="shortcut icon" type="image/png" href="{% static 'logo/favicon.ico' %}">`
  );
  html = html.replace(
    /href="\/static\/css\/tailwind\.css(?:\?[^\"]*)?"/,
    `href="{% static 'css/tailwind.css' %}?v={{ concrete_build }}"`
  );
  // The Django footer owns analytics consent and the disclaimer.
  html = html.replace(
    /<script async src="https:\/\/www\.googletagmanager\.com\/gtag\/js[^"]*"><\/script>\s*<script>[\s\S]*?<\/script>/,
    `<link rel="stylesheet" href="{% static 'blog/consent.css' %}">`
  ).replace('<body>', '<body class="retug-fixed-footer retug-workspace">');
  html = html.replace(
    /<script [^>]*src="https:\/\/cookieconsent\.popupsmart\.com[^"]*"><\/script><script>.*?<\/script>/,
    '{% include "blog/site_footer.html" %}'
  );
  html = html.replace(
    /\s*<script\s+type="module"\s+src="\/src\/main\.js"><\/script>/,
    `\n    ${BUNDLE_TAG}`
  );
  html = html.replace(/\s*<!--\s*<script\s+src="\/static\/concgui\/concgui\.bundle\.js"><\/script>\s*-->/, '');

  if (!html.startsWith('{% load static %}')) html = `{% load static %}\n${html}`;
  html = html.replace(
    /<footer class="about-modal-footer" style="flex-wrap:wrap">[\s\S]*?<\/footer>/,
    `<footer class="about-modal-footer" style="display:block">
          <strong>{% if user.is_authenticated %}Download the MSI for your Revit version{% else %}Choose your Revit version and sign in to download{% endif %}</strong>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(6.5rem,1fr));gap:.5rem;margin-top:.65rem">
            {% for year in revit_years %}
              <a class="about-modal-link" style="justify-content:center;min-height:44px;background:white;border:1px solid #d5dee6;border-radius:6px"
                 href="{% url 'revit-download' %}?year={{ year }}" target="_blank" rel="noopener"
                 aria-label="Download MSI for Revit {{ year }}">Revit {{ year }} <span aria-hidden="true">↓</span></a>
            {% endfor %}
          </div>
        </footer>`
  );
  html = html.replaceAll('<span data-connector-release></span>', 'v{{ revit_version }}');
  validateDeploymentTemplate(html);
  return `${html.trimEnd()}\n`;
}

export function validateDeploymentTemplate(html) {
  const required = [
    '{% load static %}',
    `{% static 'css/tailwind.css' %}`,
    `{% static 'logo/favicon.ico' %}`,
    BUNDLE_TAG,
    "{% static 'blog/consent.css' %}",
    '{% include "blog/site_footer.html" %}',
    '{% for year in revit_years %}',
    'id="saveProjectModal"',
    'id="importProjectModal"',
    'id="projectNotice"'
  ];
  const missing = required.filter(marker => !html.includes(marker));
  if (missing.length) throw new Error(`Deployment template is missing: ${missing.join(', ')}`);

  const forbidden = ['/src/main.js', '/static/css/tailwind.css', '/vite.svg', 'googletagmanager.com', 'cookieconsent.popupsmart.com'];
  const present = forbidden.filter(marker => html.includes(marker));
  if (present.length) throw new Error(`Development-only references remain: ${present.join(', ')}`);

  const bundleCount = html.split(BUNDLE_TAG).length - 1;
  if (bundleCount !== 1) throw new Error(`Expected one production bundle tag, found ${bundleCount}.`);
}

async function main() {
  const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
  const repositoryRoot = path.resolve(scriptDirectory, '..');
  const sourcePath = path.join(repositoryRoot, 'index.html');
  const outputPath = path.resolve(repositoryRoot, process.argv[2] ?? 'deployment/conc_gui.html');
  const template = convertIndexToDjangoTemplate(await fs.readFile(sourcePath, 'utf8'));
  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await fs.writeFile(outputPath, template, 'utf8');
  console.log(`Generated ${path.relative(repositoryRoot, outputPath)}`);
}

if (path.resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  await main();
}

