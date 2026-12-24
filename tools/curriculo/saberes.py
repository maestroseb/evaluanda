"""Genera data/saberes-primaria.json desde el Excel de concreción curricular de Primaria
(Anexo 2 de la Orden de 30/05/2023, una hoja por área y ciclo).

Uso:  python3 tools/curriculo/saberes.py CONCRECION.xlsx [data/saberes-primaria.json]
      (también la de Infantil -> data/saberes-infantil.json: se detecta por sus hojas)

Cada fila de criterio trae: col A el criterio del 1er curso del ciclo («1.2.a»),
col B el del 2º («1.2.b») y col C sus saberes básicos (bloque, sub-bloque y saberes).
El criterio «1.2.a» del 2º ciclo es el de la app «XXX.3.1.2» y el «1.2.b», «XXX.4.1.2».
Francés (FR2, 5º-6º; centro ordinario) usa los criterios del 1er ciclo de Inglés (Orden 30/5/2023):
5º = ING.1 y 6º = ING.2, con sus saberes.
OJO: Valores Cívicos y Éticos de 6º (VCE.6.*, saberes VCE.03.*) no está en el Excel: se añadió a
mano desde la Orden (BOJA 104/2023, disp. 9731). Al regenerar, consérvalo (lo vigila tests.js §30).

Salida: { "bloques":  { "LC.01.B": "Comunicación" },        bloque = 3 primeras partes del código
          "grupos":   { "LC.01.B.1": "Contexto" },          sub-bloque = código del padre (si lo hay)
          "saberes":  { "LC.01.B.1.1": "Incidencia de…" },
          "criterios": { "LCL.1.3.1": ["LC.01.B.1.1", …] } }  código de la app -> saberes
"""
import json, re, sys
import openpyxl

ERRATAS = (('auocuidado', 'autocuidado'), ('Albetización', 'Alfabetización'), ('. la vida', '. La vida'))  # del Excel
AREAS_INF = (('C.A.', 'CA'), ('DEE', 'DEE'), ('CYRR', 'CRR'))  # Infantil (hojas «C.A. 2º Ciclo»…)
AREAS = (('Lengua', 'LCL'), ('Conocimiento', 'CMN'), ('Matem', 'MAT'), ('LEX', 'ING'), ('E. Art', 'EAR'), ('E. F', 'EFI'))
COD = re.compile(r'^([A-Z]{2,4}\.0\d\.[A-Z]\d?(?:\.\d+)*)\.?\s*(.*)$')
BLOQUE = re.compile(r'^([A-Z])\.\s+(.+)$')
CRIT = re.compile(r'^\s*(\d+)\.(\d+)\b')


def normaliza(l):
    """Corrige erratas de código del Excel al inicio de la línea: «CM.0.2.C.1.1», «CM.0.1C.3»,
    «CM02.C1», «EA.02C.10», «CM.01.A2.1» y «E.F03.F.1» pasan a «CM.02.C.1.1», «CM.01.C.3»…
    y «CM.0.3C.4. Economía verde», a «CM.03.C.4.4»."""
    l = re.sub(r'^E\.F0', 'EF.0', l.strip())
    l = re.sub(r'^CM\.0\.3C\.4\.(?= Economía verde)', 'CM.03.C.4.4.', l)  # le falta el número (va entre 4.3 y 4.5)
    return re.sub(r'^([A-Z]{2,4})\.?0\.?(\d)\.?([A-Z])\.?(?=\d)', r'\1.0\2.\3.', l)


def limpia(s):
    return re.sub(r'\s+', ' ', s).strip()


def saberes_de(celda, saberes, grupos):
    """Códigos (hojas) de una celda de saberes; anota sus textos, bloques y sub-bloques."""
    items = []
    for l in (normaliza(l) for l in str(celda or '').split('\n')):
        m = COD.match(l)
        if m:
            items.append([m.group(1), m.group(2)])
        elif BLOQUE.match(l):
            pass  # «A. Sentido numérico»: el bloque sale del código (A) y se anota aparte
        elif l and items:
            items[-1][1] += ' ' + l  # texto partido en varias líneas
    codigos = [c for c, _ in items]
    out = []
    for cod, txt in items:
        txt = limpia(txt)
        if any(o.startswith(cod + '.') for o in codigos):
            grupos.setdefault(cod, txt.rstrip('.').capitalize())  # sub-bloque («CONTEXTO»)
        else:
            if len(txt) > len(saberes.get(cod, '')):
                saberes[cod] = txt
            out.append(cod)
    return out


def bloques_de(celda, bloques):
    """Nombre de cada bloque («LC.01.D» -> «Reflexión sobre…»): el de la línea «D. …» anterior a sus códigos."""
    letra = None
    for l in (normaliza(l) for l in str(celda or '').split('\n')):
        b, m = BLOQUE.match(l), COD.match(l)
        if b and not m:
            nom = limpia(b.group(2)).rstrip('.')
            nom = nom.capitalize() if nom.isupper() else nom  # «EL CUERPO…» → «El cuerpo…»
            for mal, bien in ERRATAS:
                nom = nom.replace(mal, bien)
            letra = (b.group(1), nom)
        elif m and letra:
            c = m.group(1)
            pref = '.'.join(c.split('.')[:2]) + '.' + letra[0]
            if c.startswith(pref):
                bloques.setdefault(pref, letra[1])


def main(xlsx, salida):
    wb = openpyxl.load_workbook(xlsx, read_only=True)
    saberes, grupos, bloques, criterios = {}, {}, {}, {}
    infantil = any(ws.title.startswith(k) for ws in wb.worksheets for k, _ in AREAS_INF)
    for ws in wb.worksheets:
        m = re.search(r'(\d)º [cC]iclo', ws.title)
        if infantil:
            # Infantil: solo el 2º ciclo (3-6 años, el de la app); criterio en col A y saberes
            # en col B; «1.2» del área CA es el «CA.02.1.2» de la app.
            area = next((v for k, v in AREAS_INF if ws.title.startswith(k)), None)
            if not m or not area or m.group(1) != '2':
                continue
            cols, curso = [(0, '02')], None
        else:
            area = next((v for k, v in AREAS if ws.title.startswith(k)), None)
            if not m or not area:
                continue
            ciclo = int(m.group(1))
            cols = [(0, 2 * ciclo - 1), (1, 2 * ciclo)]
        col_sab = 1 if infantil else 2
        for fila in ws.iter_rows(values_only=True):
            if len(fila) <= col_sab or not fila[col_sab]:
                continue
            for col, curso in cols:
                c = CRIT.match(str(fila[col] or ''))
                if c:
                    criterios['%s.%s.%s.%s' % (area, curso, c.group(1), c.group(2))] = saberes_de(fila[col_sab], saberes, grupos)
            bloques_de(fila[col_sab], bloques)
    for k in list(criterios):
        if k.startswith('ING.1.') or k.startswith('ING.2.'):
            criterios['FR2.%d%s' % (int(k[4]) + 4, k[5:])] = criterios[k]
    with open(salida, 'w', encoding='utf-8') as f:
        json.dump({'bloques': dict(sorted(bloques.items())), 'grupos': dict(sorted(grupos.items())),
                   'saberes': dict(sorted(saberes.items())), 'criterios': criterios}, f, ensure_ascii=False, separators=(',', ':'))
    print(len(saberes), 'saberes,', len(criterios), 'criterios ->', salida)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else 'data/saberes-primaria.json')
