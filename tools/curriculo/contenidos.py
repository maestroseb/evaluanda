"""Genera data/contenidos-primaria.json: contenidos típicos de Primaria por área, enlazados
a los saberes básicos de data/saberes-primaria.json.

Uso:  python3 tools/curriculo/contenidos.py CARPETA [data/contenidos-primaria.json]
      (Infantil: CARPETA con CA.json, DEE.json y CRR.json -> data/contenidos-infantil.json)
      (Secundaria: --secundaria CARPETA con un JSON por materia, MAT.json… -> data/contenidos-secundaria.json;
       claves «S:MAT» e ids «c:S.MAT.titulo», porque sus códigos coinciden con los de Primaria)

CARPETA tiene un JSON por área (LCL, MAT, CMN, ING, FR2, EAR, EFI), cada uno un array de
{ "t": título, "cursos": [3, 4], "saberes": ["LC.02.B.3.5", …] }. Un contenido de varios
cursos (unas editoriales lo dan en uno y otras en otro) va una vez con todos ellos.

Salida: { "contenidos": { "MAT": [ { "id": "c:MAT.raices-cuadradas", "t": "Raíces cuadradas",
"cursos": [5, 6], "saberes": [...] } ] } }. El id sale del título (estable al regenerar):
las actividades lo guardan junto a sus saberes.
"""
import json, os, re, sys, unicodedata

AREAS = {'LCL': 'LC', 'MAT': 'MA', 'CMN': 'CM', 'ING': 'LEX', 'FR2': 'LEX', 'EAR': 'EA', 'EFI': 'EF'}
# Infantil (2º ciclo): {t, edades: [3, 4, 5], saberes}; en la app su «curso» es el ciclo
# (criterios «CA.02.1.1»), así que van con cursos [2] y conservan las edades.
AREAS_INF = {'CA': 'CA', 'DEE': 'DEE', 'CRR': 'CRR'}


def slug(t):
    t = unicodedata.normalize('NFD', t.lower())
    t = ''.join(c for c in t if unicodedata.category(c) != 'Mn')
    return re.sub(r'[^a-z0-9]+', '-', t).strip('-')[:60].rstrip('-')


def main_secundaria(carpeta, salida):
    raiz = os.path.join(os.path.dirname(__file__), '..', '..')
    datos = json.load(open(os.path.join(raiz, 'data', 'saberes-secundaria.json'), encoding='utf-8'))
    sab = datos['saberes']
    # Un contenido solo se ve si alguno de sus saberes va con un criterio de su materia y curso.
    # Saber sin criterio (padre o subapartado, según la materia): se usa el antecesor más
    # cercano con criterio o, si no lo hay, sus subsaberes con criterio.
    con_crit = set(x for l in datos['criterios'].values() for x in l)

    def con_criterio(s):
        if s in con_crit:
            return [s]
        p = s.split('.')
        for i in range(len(p) - 1, 3, -1):
            if '.'.join(p[:i]) in con_crit:
                return ['.'.join(p[:i])]
        return [h for h in sorted(con_crit) if h.startswith(s + '.')]
    out, errores = {}, []
    for f in sorted(os.listdir(carpeta)):
        if not f.endswith('.json'):
            continue
        mat, ids, lista = f[:-5], set(), []
        for c in json.load(open(os.path.join(carpeta, f), encoding='utf-8')):
            t = re.sub(r'\s+', ' ', str(c.get('t', ''))).strip()
            saberes = [s for s in dict.fromkeys(c.get('saberes', [])) if s in sab and s.split('.')[0] == mat]
            saberes = list(dict.fromkeys(x for s in saberes for x in con_criterio(s)))
            # Cada curso necesita algún saber de ese curso de la materia («MAT.2.…» para 2º).
            cursos = sorted({int(n) for n in c.get('cursos', []) if any(s.split('.')[1] == str(int(n)) for s in saberes)})
            if not t or not cursos:
                errores.append('%s: descartado %r' % (mat, t))
                continue
            base = 'c:S.%s.%s' % (mat, slug(t) or 'x')
            i, cid = 2, base
            while cid in ids:
                cid, i = '%s-%d' % (base, i), i + 1
            ids.add(cid)
            lista.append({'id': cid, 't': t, 'cursos': cursos, 'saberes': saberes})
        out['S:' + mat] = lista
    with open(salida, 'w', encoding='utf-8') as fh:
        json.dump({'contenidos': out}, fh, ensure_ascii=False, separators=(',', ':'))
    for e in errores:
        print('aviso:', e)
    print(sum(len(v) for v in out.values()), 'contenidos de', len(out), 'materias ->', salida)


def main(carpeta, salida):
    raiz = os.path.join(os.path.dirname(__file__), '..', '..')
    infantil = os.path.exists(os.path.join(carpeta, 'CA.json'))
    sab = json.load(open(os.path.join(raiz, 'data', 'saberes-infantil.json' if infantil else 'saberes-primaria.json'),
                         encoding='utf-8'))['saberes']
    out, errores = {}, []
    for area, pref in (AREAS_INF if infantil else AREAS).items():
        f = os.path.join(carpeta, area + '.json')
        if not os.path.exists(f):
            errores.append('falta ' + f)
            continue
        ids, lista = set(), []
        for c in json.load(open(f, encoding='utf-8')):
            t = re.sub(r'\s+', ' ', str(c.get('t', ''))).strip()
            cursos = [2] if infantil else sorted({int(x) for x in c.get('cursos', [])})
            saberes = [s for s in dict.fromkeys(c.get('saberes', [])) if s in sab and s.startswith(pref + '.')]
            # Cada curso necesita algún saber de su ciclo (1º-2º → 01, 3º-4º → 02, 5º-6º → 03).
            if not infantil:
                cursos = [n for n in cursos if 1 <= n <= 6 and any(s.split('.')[1] == '%02d' % ((n + 1) // 2) for s in saberes)]
            elif not saberes:
                cursos = []
            if not t or not cursos:
                errores.append('%s: descartado %r' % (area, t))
                continue
            base = 'c:%s.%s' % (area, slug(t)) if slug(t) else 'c:%s.x' % area
            i, cid = 2, base
            while cid in ids:
                cid, i = '%s-%d' % (base, i), i + 1
            ids.add(cid)
            x = {'id': cid, 't': t, 'cursos': cursos, 'saberes': saberes}
            if infantil:
                x['edades'] = sorted({int(e) for e in c.get('edades', []) if int(e) in (3, 4, 5)})
            lista.append(x)
        out[area] = lista
    with open(salida, 'w', encoding='utf-8') as fh:
        json.dump({'contenidos': out}, fh, ensure_ascii=False, separators=(',', ':'))
    for e in errores:
        print('aviso:', e)
    print(sum(len(v) for v in out.values()), 'contenidos ->', salida,
          {a: len(v) for a, v in out.items()})


if __name__ == '__main__':
    if sys.argv[1] == '--secundaria':
        main_secundaria(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else 'data/contenidos-secundaria.json')
    else:
        main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else 'data/contenidos-primaria.json')
