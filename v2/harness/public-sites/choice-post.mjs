export const CHOICE_FORM_URL = 'https://testpages.eviltester.com/pages/forms/html-form/';
export const CHOICE_RESULT_URL = CHOICE_FORM_URL + 'submit';
export const CHOICE_GOAL = { username: 'navigation-bench', comments: 'Checkbox and radio POST qualification.',
  checkboxes: ['cb1', 'cb2'], radioval: 'rd3' };
export const CHOICE_INITIAL = { checkboxes: ['cb3'], radios: ['rd2'] };
const boxes = ['cb1', 'cb2', 'cb3'], radios = ['rd1', 'rd2', 'rd3'];

// Project fixed option codes and equality booleans only. Passwords, file data,
// unrelated fields and arbitrary text never enter the public observation.
export function projectChoicePost(body, contentType) {
  if (typeof body !== 'string' || body.length > 64_000
    || !/^application\/x-www-form-urlencoded(?:;|$)/i.test(contentType ?? '')) return { available: false };
  const form = new URLSearchParams(body);
  const one = (name, value) => form.getAll(name).length === 1 && form.get(name) === value;
  const codes = (name, allowed) => form.getAll(name).slice(0, 4).map(value => allowed.includes(value) ? value : 'other');
  return { available: true, username_matches: one('username', CHOICE_GOAL.username),
    comments_matches: one('comments', CHOICE_GOAL.comments), checkboxes: codes('checkboxes[]', boxes), radios: codes('radioval', radios),
    other_fields_unchanged: (form.get('password') ?? '') === '' && (form.get('filename') ?? '') === ''
      && one('hiddenField', 'Hidden Field Value') && one('dropdown', 'dd3')
      && one('reportmissingparams', 'checkboxes[],multipleselect[],filename')
      && JSON.stringify(form.getAll('multipleselect[]')) === JSON.stringify(['ms4']) };
}

export const choiceRequestMatches = value => value?.available === true && value.username_matches === true
  && value.comments_matches === true
  && JSON.stringify(value.checkboxes) === JSON.stringify(CHOICE_GOAL.checkboxes)
  && JSON.stringify(value.radios) === JSON.stringify([CHOICE_GOAL.radioval]);
export const choiceFieldsMatch = value => choiceRequestMatches(value) && value.other_fields_unchanged === true;

/** Serialized into the measured browser as a read-only snapshot function.
 * All dependencies are arguments or locals, including the fixed allowlists. */
export function choicePostDocument(goal) {
  const codes = (values, allowed) => values.slice(0, 4).map(value => allowed.includes(value) ? value : 'other');
  const form = document.querySelector('form[method="post"]');
  const values = (selector, root = form) => [...root.querySelectorAll(selector)].map(node => node.value);
  const formValue = name => form.querySelector(`[name="${name}"]`)?.value;
  const initial = form ? { method: form.method, action: form.action, encoding: form.enctype,
    checkbox_count: form.querySelectorAll('input[type="checkbox"][name="checkboxes[]"]').length,
    radio_count: form.querySelectorAll('input[type="radio"][name="radioval"]').length,
    other_fields_unchanged: formValue('password') === '' && formValue('filename') === ''
      && formValue('hiddenField') === 'Hidden Field Value' && formValue('dropdown') === 'dd3'
      && formValue('reportmissingparams') === 'checkboxes[],multipleselect[],filename'
      && JSON.stringify([...(form.querySelector('[name="multipleselect[]"]')?.selectedOptions ?? [])].map(option => option.value)) === JSON.stringify(['ms4']),
    checkboxes: codes(values('input[type="checkbox"][name="checkboxes[]"]:checked'), ['cb1', 'cb2', 'cb3']),
    radios: codes(values('input[type="radio"][name="radioval"]:checked'), ['rd1', 'rd2', 'rd3']) } : null;
  const result = document.querySelector('#rendered-form-results');
  if (!result || !result.checkVisibility({ checkVisibilityCSS: true })) return { initial, result: null };
  const read = id => [...result.querySelectorAll(`#_${id} > ul > li`)].map(node => node.textContent.trim());
  const single = (id, value) => JSON.stringify(read(id)) === JSON.stringify([value]);
  const empty = id => result.querySelector(`#_${id}`)?.getAttribute('data-hasvalue') === 'no' && read(id).length === 0;
  const complete = ['username', 'comments', 'checkboxes', 'radioval', 'password', 'filename', 'hiddenField', 'multipleselect', 'dropdown']
    .every(id => result.querySelector(`#_${id}`));
  return { initial, result: { available: complete, username_matches: single('username', goal.username),
    comments_matches: single('comments', goal.comments), checkboxes: codes(read('checkboxes'), ['cb1', 'cb2', 'cb3']),
    radios: codes(read('radioval'), ['rd1', 'rd2', 'rd3']),
    other_fields_unchanged: empty('password') && empty('filename') && single('hiddenField', 'Hidden Field Value')
      && single('multipleselect', 'ms4') && single('dropdown', 'dd3') } };
}

export async function readChoiceForm(page) {
  const response = await page.goto(CHOICE_FORM_URL, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  if (!response?.ok() || page.url() !== CHOICE_FORM_URL) throw new Error('Choice form unavailable or redirected');
  const { initial } = await page.evaluate(choicePostDocument, CHOICE_GOAL);
  if (!initial || initial.method !== 'post' || initial.action !== CHOICE_RESULT_URL
    || initial.encoding !== 'application/x-www-form-urlencoded' || initial.checkbox_count !== 3 || initial.radio_count !== 3
    || initial.other_fields_unchanged !== true
    || JSON.stringify(initial.checkboxes) !== JSON.stringify(CHOICE_INITIAL.checkboxes)
    || JSON.stringify(initial.radios) !== JSON.stringify(CHOICE_INITIAL.radios)) throw new Error('Choice form structure or defaults changed');
  return { available: true, expected: structuredClone(CHOICE_GOAL), initial: structuredClone(CHOICE_INITIAL) };
}

/** Reference drive only. Agent adapters never call this function. */
export async function submitChoiceReference(page, { navigate = true } = {}) {
  if (navigate) await readChoiceForm(page);
  const form = page.locator('form[method="post"]');
  await form.locator('[name="username"]').fill(CHOICE_GOAL.username);
  await form.locator('[name="comments"]').fill(CHOICE_GOAL.comments);
  await form.locator('[type="checkbox"][value="cb1"]').check();
  await form.locator('[type="checkbox"][value="cb2"]').check();
  await form.locator('[type="checkbox"][value="cb3"]').uncheck();
  await form.locator('[type="radio"][value="rd3"]').check();
  const [response] = await Promise.all([page.waitForResponse(response => response.url() === CHOICE_RESULT_URL
    && response.request().method() === 'POST'), form.locator('[type="submit"]').click()]);
  await page.waitForURL(CHOICE_RESULT_URL);
  await page.locator('#rendered-form-results #_valueradioval').waitFor();
  const { result } = await page.evaluate(choicePostDocument, CHOICE_GOAL);
  if (response.status() !== 200 || !choiceFieldsMatch(result)) throw new Error('Choice form did not echo the submitted fields');
  return structuredClone(CHOICE_GOAL);
}
