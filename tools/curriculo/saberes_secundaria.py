"""Genera data/saberes-secundaria.json desde el Excel de concreción curricular de
Secundaria (ESO, Bachillerato, Diversificación y CFGB; hoja «DATOS» con tablas en paralelo:
criterios, saberes con su jerarquía y relación criterio–saber).

Uso:  python3 tools/curriculo/saberes_secundaria.py CONCRECION_SECUNDARIA.xlsx [data/saberes-secundaria.json]

Mismo formato que saberes-primaria.json, con dos diferencias:
- Los criterios van con «S:» delante («S:LCL.1.1.1»): hay códigos iguales en Primaria y ESO
  (LCL.1.1.1 es 1º de Primaria y 1º de ESO). La app los pide así para las clases de Secundaria.
- Los saberes son de materia y curso («BYG.1.A.1»; subapartados «EFI.1.A.1.1»), sin grupos.
"""
import json, re, sys
import openpyxl

COL_CRIT, COL_SAB_MAT, COL_SAB_NIV, COL_SAB_REF, COL_SAB_TXT, COL_REL_CRIT, COL_REL_SAB = 29, 35, 36, 37, 38, 42, 43


def ref(r):
    """«FyQ.3.E.2.» → «FYQ.3.E.2» (erratas de mayúsculas y punto final)."""
    return str(r or '').strip().rstrip('.').upper()


def limpia(s):
    return re.sub(r'\s+', ' ', str(s or '')).strip()


def main(xlsx, salida):
    filas = list(openpyxl.load_workbook(xlsx, read_only=True, data_only=True).worksheets[0].iter_rows(values_only=True))[5:]
    bloques, saberes, criterios = {}, {}, {}
    for f in filas:
        if not (f[COL_SAB_MAT] and f[COL_SAB_REF]):
            continue
        mat, r, txt = ref(f[COL_SAB_MAT]), ref(f[COL_SAB_REF]), limpia(f[COL_SAB_TXT])
        if re.fullmatch(r'[A-ZÑ]', r):  # jerarquía 0: bloque «A.» de la materia
            bloques[mat + '.' + r] = txt.rstrip('.')
        elif txt and re.fullmatch(r'[A-Z]{2,4}\.\d\.[A-ZÑ](\.\d+)+', r):  # fuera notas al pie («*»)
            saberes[r] = txt
    for f in filas:
        if f[COL_REL_CRIT] and f[COL_REL_SAB]:
            s = ref(f[COL_REL_SAB])
            if s in saberes:
                criterios.setdefault('S:' + str(f[COL_REL_CRIT]).strip(), [])
                if s not in criterios['S:' + str(f[COL_REL_CRIT]).strip()]:
                    criterios['S:' + str(f[COL_REL_CRIT]).strip()].append(s)
    for f in filas:  # criterios sin ningún saber: también constan (lista vacía)
        if f[COL_CRIT]:
            criterios.setdefault('S:' + str(f[COL_CRIT]).strip(), [])
    clave = lambda c: [int(x) if x.isdigit() else x for x in c.split('.')]
    with open(salida, 'w', encoding='utf-8') as fh:
        json.dump({'bloques': dict(sorted(bloques.items())), 'grupos': {},
                   'saberes': dict(sorted(saberes.items(), key=lambda kv: clave(kv[0]))), 'criterios': criterios},
                  fh, ensure_ascii=False, separators=(',', ':'))
    print(len(saberes), 'saberes,', len(bloques), 'bloques,', len(criterios), 'criterios ->', salida)


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else 'data/saberes-secundaria.json')
