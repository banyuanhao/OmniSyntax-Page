"""Read-only collector for the MMAU examples: prints, for the paper's 100 sound and music questions, every answer of the 4x4 grid and
the paths of each encoder's program and source-free replay. Run it on the host that holds the runs and save the output as
.cache/mmau_nonspeech/cells.json; build_single_examples.py checks the grid against the paper before using it.

  ssh HOST 'python3 -I -' < scripts/collect_mmau_cells.py > .cache/mmau_nonspeech/cells.json
"""
import json
from pathlib import Path
R=Path('/nfs/data/hgzhou42/omnisyntax/resources/runs')
L,D,A,F,B=(R/x for x in ('audio_info_ladder_v1','audio_ladder_deaf_encoders_v1','audio_ladder_argon_clean_v1','audio_ladder_fable_qa_v1','audio_code_bench_v1'))
sub=json.load(open('/nfs/data/hgzhou42/omnisyntax/data/mmau_test_mini_v1/subset.json'))['items']
def qa(s,e,c):
    if e=='orig': return L/f'qa/mmau/{s}__audio__{c}'
    if e=='opus': return F/f'qa/fable__code-opus_L3__{c}' if s=='fable' else L/f'qa/mmau/{s}__code-opus_L3__{c}'
    if e=='argon': return A/f'qa/{s}__code-argon_clean__{c}'
    return D/f'qa/{s}__code-{e}_L3__{c}'
def enc(e,c):
    if e=='argon': return A/f'encode/argon_clean__{c}'
    if e!='opus': return D/f'encode/{e}_L3__{c}'
    p=L/f'encode/mmau/opus_L3__{c}'
    return p if p.is_dir() else B/f'encode/opus__{c}'
out=[]
for i,it in enumerate(sub):
    c=f'c{i:03d}'; cells={}
    for s in ('opus','astra','argon','fable'):
        for e in ('opus','astra','argon','fable')+(('orig',) if s=='argon' else ()):
            r=json.load(open(qa(s,e,c)/'result.json')); assert r['gold']==it['gold_index'],c
            cells[f'{s}|{e}']=dict(ok=bool(r.get('correct')),i=r.get('answer_index'),qa=str(qa(s,e,c)))
    en={}
    for e in ('opus','astra','argon','fable'):
        d=enc(e,c); r=json.load(open(d/'result.json')); py=list((d/'final_replay').rglob('audio.py')); wav=list((d/'final_replay').rglob('*.wav'))
        en[e]=dict(dir=str(d),status=r.get('status'),py=[str(x) for x in py],wav=[str(x) for x in wav])
    out.append(dict(clip=c,cells=cells,enc=en,**{k:it[k] for k in ('task','category','sub_category','difficulty','question','choices','gold_index','source_wav','duration_s')}))
print(json.dumps(out))
