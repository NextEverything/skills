"""Maintainer check. Fetch only the six named public policy pages, never a cart."""
from concurrent.futures import ThreadPoolExecutor
from html.parser import HTMLParser
from pathlib import Path
from datetime import datetime, timezone, timedelta
from urllib.request import build_opener, HTTPRedirectHandler, Request
from urllib.error import HTTPError
from urllib.parse import urlsplit
import json, re, sys

class VisibleText(HTMLParser):
    def __init__(self):
        super().__init__()
        self.hidden = 0
        self.text = []
    def handle_starttag(self, tag, attrs):
        if tag in ('script','style','svg','template'):
            self.hidden += 1
    def handle_endtag(self, tag):
        if tag in ('script','style','svg','template'):
            self.hidden = max(0,self.hidden-1)
    def handle_data(self, data):
        if not self.hidden:
            self.text.append(data)

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args):
        return None

def amount(n):
    whole, frac = f'{n:.2f}'.split('.')
    return r'(?<![0-9])'+whole+(r'[,.]'+frac if frac!='00' else r'(?:[,.]00)?')+r'\s*(?:zł|pln)'

def markers(p):
    if p['id']=='kamami':
        return [r'przekraczającej\s+'+amount(p['freeAbove'])]+[
            name+r'.{0,600}?koszt dostawy.{0,12}'+amount(p['methods'][method])
            for name,method in [('automat gls','gls-locker'),('paczkomat inpost','inpost-locker'),
                                ('kurier inpost','inpost-courier'),('kurier gls','gls-courier')]]
    if p['id']=='digikey-direct':
        return [r'od\s+'+amount(p['freeFrom']),r'poniżej.{1,60}'+amount(p['methods']['standard']),r'platformy handlowej']
    if p['id']=='botland':
        return [r'darmowa dostawa.{0,60}od\s+'+amount(p['freeFrom'])]
    if p['id']=='mouser':
        return [r'większości zamówień powyżej\s+'+amount(p['freeAbove'])]
    if p['id']=='allegro':
        return [r'jednego sprzedającego',r'nie przekroczy\s+'+amount(p['maxFee'])]+[
            amount(v) for v in set(y for limits in p['thresholds'].values() for y in limits.values())]
    if p['id']=='amazon':
        return [r'prime.{0,160}darmow.{0,140}bez minimalnej wartości zamówienia']
    raise ValueError('Unknown profile')

hosts={'kamami':'kamami.pl','digikey-direct':'www.digikey.pl','botland':'botland.com.pl',
       'allegro':'help.allegro.com','amazon':'www.aboutamazon.pl','mouser':'www.mouser.pl'}

def probe(p):
    source=p['source']
    parts=urlsplit(source)
    if parts.scheme!='https' or parts.netloc!=hosts[p['id']]:
        return 'review_source'
    try:
        req=Request(source,headers={'User-Agent':'NextEverything-ShippingCheck/1.0'})
        with build_opener(NoRedirect).open(req,timeout=12) as res:
            data=res.read(3500001)
            if len(data)>3500000 or res.headers.get_content_type()!='text/html':
                return 'review_content'
            parser=VisibleText()
            parser.feed(data.decode(res.headers.get_content_charset() or 'utf-8',errors='replace'))
            body=' '.join(' '.join(parser.text).lower().split())
        return 'markers_present' if all(re.search(s,body) for s in markers(p)) else 'review_terms'
    except HTTPError as err:
        return 'http_'+str(err.code)
    except (OSError,ValueError,LookupError):
        return 'unreachable'

if __name__=='__main__':
    if sys.argv[1:]!=['--online']:
        sys.exit('Use --online to check public terms without sending any order details.')
    db=json.loads((Path(__file__).resolve().parents[1]/'skills/next-everything/references/shipping.json').read_text())
    now=datetime.now(timezone.utc)
    expiry=datetime.fromisoformat(db['checked']).replace(tzinfo=timezone.utc)+timedelta(days=db['maxAgeDays'])
    with ThreadPoolExecutor(max_workers=6) as pool:
        status=list(pool.map(probe,db['profiles']))
    print(json.dumps({'observedAt':now.isoformat(),'catalogChecked':db['checked'],'catalogExpired':now>=expiry,
        'termsChangedAutomatically':False,'note':'Signals only. Review original terms. A match does not renew the snapshot.',
        'checks':[{'id':p['id'],'status':s,'source':p['source']} for s,p in zip(status,db['profiles'])]},indent=2))
    sys.exit(2 if now>=expiry or any(s!='markers_present' for s in status) else 0)
