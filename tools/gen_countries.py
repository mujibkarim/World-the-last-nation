# Regenerate the seed file: python3 tools/gen_countries.py src/seed/countries.json  (needs: pip install babel)
"""Builds src/seed/countries.json from countries.tsv.
Adds ISO 3166-1 numeric codes (from CLDR data shipped with Babel) and
game resource endowments (0-3). Endowments are game-balance values loosely
inspired by well-known producers; they are not real statistics."""
import json, os, pickle, hashlib, sys
import babel

here = os.path.dirname(__file__)
g = pickle.load(open(os.path.join(os.path.dirname(babel.__file__), 'global.dat'), 'rb'))
num = {}
for k, v in g['territory_aliases'].items():
    if k.isdigit() and len(k) == 3 and len(v) == 1 and len(v[0]) == 2:
        num.setdefault(v[0], k)
# CLDR maps some numeric codes for historical entities; force canonical ones
num.update({'DE': '276', 'ET': '231', 'SD': '729', 'YE': '887', 'SS': '728'})

HAND = {
 'oil': {'SA':3,'RU':3,'US':3,'IQ':3,'IR':3,'AE':3,'KW':3,'VE':3,'CA':3,'NG':2,'KZ':2,'QA':2,'NO':2,'LY':2,'DZ':2,'AO':2,'BR':2,'MX':2,'OM':2,'AZ':2,'CN':2,'GY':2,'EC':1,'CO':1,'GA':1,'CG':1,'GQ':1,'SS':1,'BN':1,'MY':1,'ID':1,'EG':1,'AR':1,'GB':1,'TM':1,'BH':1,'TT':1,'YE':1,'SY':1},
 'gas': {'RU':3,'US':3,'QA':3,'IR':3,'TM':3,'NO':2,'DZ':2,'AU':2,'CA':2,'SA':2,'CN':2,'MY':2,'ID':2,'EG':2,'NG':2,'AE':2,'UZ':2,'AZ':1,'OM':1,'TT':1,'MZ':2,'NL':1,'AR':1,'IQ':1,'KZ':1,'BN':1,'BD':1,'PK':1,'TZ':1,'IL':1},
 'wheat': {'CN':3,'IN':3,'RU':3,'US':3,'FR':3,'CA':3,'UA':3,'PK':2,'DE':2,'AU':2,'AR':2,'KZ':2,'TR':2,'GB':2,'IR':2,'PL':2,'EG':1,'RO':2,'ET':1,'UZ':1,'MA':1,'ES':1,'IT':1,'BG':1,'HU':1,'AF':1,'SY':1,'DZ':1,'CZ':1,'DK':1,'LT':1,'BR':1,'MX':1,'IQ':1,'RS':1},
 'rice': {'CN':3,'IN':3,'BD':3,'ID':3,'VN':3,'TH':3,'MM':2,'PH':2,'PK':2,'JP':2,'BR':1,'KH':2,'NP':1,'EG':1,'US':1,'KR':1,'LK':1,'LA':1,'MG':2,'NG':1,'MY':1,'TZ':1,'IR':1,'GN':1,'ML':1,'SL':1,'CO':1,'PE':1,'GY':1,'UY':1},
 'iron': {'AU':3,'BR':3,'CN':3,'IN':2,'RU':2,'UA':2,'ZA':2,'CA':2,'SE':2,'KZ':2,'IR':1,'US':1,'MR':2,'CL':1,'PE':1,'MX':1,'TR':1,'LR':1,'GN':1,'SL':1,'NO':1,'VE':1,'MN':1},
 'copper': {'CL':3,'PE':3,'CD':3,'CN':2,'US':2,'AU':2,'ZM':3,'RU':2,'MX':2,'KZ':2,'MN':1,'CA':1,'ID':1,'PL':1,'IR':1,'PA':1,'AR':1,'PG':1,'LA':1,'BW':1,'AF':1,'PK':1,'UZ':1,'RS':1,'BG':1},
 'gold': {'CN':3,'AU':3,'RU':3,'US':2,'CA':2,'GH':2,'ZA':2,'PE':2,'ML':2,'BF':2,'UZ':2,'SD':1,'ID':1,'BR':1,'MX':1,'PG':1,'TZ':2,'KZ':1,'GN':1,'CI':1,'KG':1,'SR':1,'GY':1,'CO':1,'AR':1,'ZW':1,'PH':1,'MN':1,'CD':1,'EG':1,'SA':1,'TJ':1},
 'lithium': {'AU':3,'CL':3,'CN':2,'AR':3,'BR':1,'ZW':2,'BO':2,'PT':1,'US':1,'CA':1,'CD':1,'MX':1,'AF':1,'RS':1,'NA':1,'DE':1},
}
RAW = list(HAND.keys())

def h(s):
    return int(hashlib.sha256(s.encode()).hexdigest()[:8], 16)

out = []
for line in open(os.path.join(here, 'countries.tsv'), encoding='utf-8'):
    line = line.strip()
    if not line: continue
    iso2, name, capital, cont, pop, lat, lon, tier = line.split('|')
    if iso2 not in num:
        sys.exit('no numeric for ' + iso2)
    endow = {r: HAND[r].get(iso2, 0) for r in RAW}
    # Every nation gets at least two endowed resources (small-country fairness).
    have = sum(1 for v in endow.values() if v > 0)
    i = 0
    while have < 2:
        r = RAW[(h(iso2 + str(i))) % len(RAW)]
        if endow[r] == 0:
            endow[r] = 1; have += 1
        i += 1
    out.append({'iso2': iso2, 'numeric': num[iso2], 'name': name, 'capital': capital,
                'continent': cont, 'populationM': float(pop), 'lat': float(lat),
                'lon': float(lon), 'devTier': int(tier), 'endowment': endow})

iso = [c['iso2'] for c in out]
assert len(iso) == len(set(iso)), 'duplicate iso'
assert len(set(c['numeric'] for c in out)) == len(out), 'duplicate numeric'
print('countries:', len(out))
json.dump(out, open(sys.argv[1], 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
