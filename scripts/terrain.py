"""Bake the eroded cone, lava channels and geological cut into a local mesh atlas."""
import json
import sys
from pathlib import Path
import numpy as np
from scipy.ndimage import map_coordinates, gaussian_filter
from PIL import Image

out = Path(sys.argv[1])
rng = np.random.default_rng(744)
noise_table = rng.standard_normal((512, 512), dtype=np.float32)
meshes = []


def noise(x, y):
    x, y = np.broadcast_arrays(x, y)
    return map_coordinates(noise_table, [y, x], order=1, mode="grid-wrap")


def fade(x, a, b):
    t = np.clip((x-a)/(b-a), 0, 1)
    return t*t*(3-2*t)


def mix(a, b, weight):
    return a + (b-a)*weight[..., None]


def save_maps(name, rock, heat, grain):
    # The emissive map holds both the incandescent core and the cooling edges.
    intensity = np.clip(heat*(0.78+0.18*grain), 0, 1)
    bright = np.stack([np.sqrt(intensity), intensity**1.65*0.68, intensity**3*0.29], -1)
    rock = mix(rock, np.array([94, 24, 6]), np.sqrt(heat))
    for label, data in [('rock', rock), ('heat', bright*255)]:
        Image.fromarray(np.uint8(np.clip(data, 0, 255))).save(
            out/f'{name}-{label}.jpg', quality=94, subsampling=0)


def mesh(name, material, x, y, z, u, v, reverse=False):
    points = np.stack(np.broadcast_arrays(x, y, z, u, v), -1).astype('<f4')
    assert np.isfinite(points).all()
    points.tofile(out/f'{name}.bin')
    meshes.append(dict(name=name, material=material, rows=points.shape[0],
                       cols=points.shape[1], reverse=reverse))


def bake_slope():
    # Keep erosion aligned with drainage. Each octave varies much more slowly
    # downslope than across it, so the profile stays continuous at the summit.
    r = np.linspace(0, 1, 1281, dtype='f')[:, None]
    a = np.linspace(0, 2*np.pi, 3073, dtype='f')[None, :]
    c, s = np.cos(a), np.sin(a)
    rim = .224+.02*np.sin(2*a+.2)+.012*np.cos(5*a)+.006*np.sin(7*a+.3)
    radius = r*(1+.045*np.cos(3*a+.16)+.028*np.sin(6*a)+.012*noise(4*c, 4*s))
    x, z = radius*c, radius*s*.94
    crest = .69+.048*s+.019*np.sin(3*a+.8)+.013*np.cos(6*a)+.006*noise(6*c, 6*s)
    t = np.clip((r-rim)/(1-rim), 0, 1)
    incline = (1-t)**2.20*(1+.51*t)
    cone = .066+(crest-.066)*incline
    bowl = .542+(crest-.542)*fade(r/rim, .48, 1.035)
    height = np.where(r < rim, bowl, cone)
    # Large lateral buttresses merge into a low apron at the base.
    direction = a+.051*noise(3*x+20, 3*z)+.045*np.sin(7*r+3*a)
    def flutes(scale, twist):
        return noise(np.cos(direction)*scale+twist*r+70, np.sin(direction)*scale+twist*r+41)
    macro = flutes(3.2, 1.4)
    channels = flutes(10, 2.2)
    ridges = flutes(23, 3.5)
    streaks = flutes(57, 8)
    fine = noise(108*x, 108*z)
    dust = noise(320*x+10, 320*z-11)
    grain = noise(750*x, 750*z)
    flank = fade(r/rim, .86, 1.56)*(1-fade(r, .65, 1))
    height += flank*(.027*macro+.014*channels+.007*ridges+.003*streaks)
    # Weathered lava domes and old flow fronts break up the eroded apron.
    outcrop = np.zeros_like(height)
    for azimuth,center,width,length,relief in [
            (-2.25,.53,.105,.23,.105),(-.58,.65,.082,.20,.076),
            (-1.78,.74,.088,.14,.052),(-2.87,.71,.13,.16,.073),
            (.55,.58,.105,.26,.115),(1.72,.44,.121,.19,.085),
            (2.54,.70,.093,.23,.105),(.08,.84,.075,.09,.049)]:
        across = r*np.sin(a-azimuth)+.014*channels+.008*ridges
        along = r*np.cos(a-azimuth)-center
        shape = (across/width)**2+(along/length)**2
        outcrop += relief*np.maximum(0,1.0-shape)**1.55
    height += outcrop
    talus = fade(r/rim,.84,1.22)*(.35+.65*fade(macro+.45*channels,-.9,.8))
    broken = np.abs(noise(x*22+1.6*channels,z*21+1.2*channels))
    height += talus*(.008*noise(x*9,z*10)+.005*broken+.003*noise(38*x,36*z))
    height += .007*fade(r,.58,.84)*noise(10*x,10*z)

    height += fade(r/rim, .58, .98)*(.004*noise(x*11, z*11)+.0018*noise(x*27, z*27)+.00085*fine)
    # These radial lava beds fork on the lower slopes. The width is in world units.
    heat = np.zeros_like(height)
    beds = np.zeros_like(height)
    for start, end, angle, bend, width, phase in [
            (.13,.89,-1.15,.42,.009,1),(.41,.78,-1.15,-.66,.005,1),
            (.15,.58,-2.36,-.22,.004,3),(.16,.71,.64,.20,.007,4),
            (.18,.94,2.38,-.37,.006,5),(.17,.55,-.16,.19,.004,0)]:
        route = angle+.079*np.sin(10*r+phase)+.025*np.sin(33*r+phase)+.01*noise(r*70, phase)
        if start == .41:
            route += .42*(.41-.19)
        route += bend*np.maximum(0,r-max(.19,start))
        d = np.abs(np.arctan2(np.sin(a-route), np.cos(a-route)))*r
        w = width*(1.55-.82*r+.19*noise(27*r, phase+31))
        envelope = fade(r,start,start+.03)*(1-fade(r,end-.07,end))
        trench = np.exp(-(d/(w*2.7+.0001))**2)*envelope
        beds = np.maximum(beds,trench)
        flow = 1-fade(d/(w+.0002)+.12*dust, .14, 1.18)
        heat = np.maximum(heat, flow*envelope)
    height -= .009*beds
    pool = 1-fade(height+.001*grain, .557, .569)
    pool *= 1-fade(r/rim,.72,.95)
    heat = np.maximum(heat,pool*(.70+.29*np.exp(-np.abs(noise(x*22,z*22))*7)))
    height = np.maximum(height, (.558+.0011*noise(36*x,36*z))*(1-fade(r/rim,.84,1.0)))
    # Smooth the hard transition between the inner wall and outer slope.
    height = gaussian_filter(height, (3.1, 1.0), mode=('nearest','wrap'))
    slope = np.gradient(height,axis=0)*1280
    cross = np.gradient(height,axis=1)*489/np.maximum(r,.06)
    hollow = np.clip((gaussian_filter(height,(12,10),mode=('nearest','wrap'))-height)*46,-.36,.5)
    ash = fade(.5*macro+.32*channels+.42*noise(x*8,z*8)+.55*fade(r,.61,1), -.9,1.55)
    rock = mix(np.array([53,54,59]),np.array([134,123,104]),ash)
    oxidation = fade(.45*noise(x*6,z*6)+.5*streaks+.5*beds+.7*(r<rim),.18,1.69)
    rock = mix(rock,np.array([130,68,41]),oxidation*.67)
    fissures = np.abs(flutes(104,14)+.25*fine)
    shade = 1-hollow+.092*fine+.085*dust+.10*grain+.07*streaks+.055*ridges
    shade -= .16*np.exp(-fissures*5)+.22*beds
    shade += .13*np.clip(cross,-1,1)-.05*np.clip(slope,-2,2)
    # Rock fissures meet along faults of different scales on the same exposure.
    joint = np.abs(noise(52*x+streaks*.5,49*z+channels*.5)+.13*dust)
    shade += talus*(.26*noise(42*x,41*z)+.13*broken-.32*np.exp(-joint*8))
    shade += .10*noise(x*67+3*macro,z*71)+.085*noise(x*145,z*132)
    shade -= .18*fade(outcrop,.004,.063)
    rock *= np.clip(shade,.22,1.79)[...,None]
    save_maps('Flank',rock,heat,dust*.75+grain*.32)
    # Shared sample points on both halves keep the cut perfectly flush.
    for name, first in [('Back',0),('Front',1536)]:
        region = np.s_[::8,first:first+1537:8]
        mesh(name,'Flank',x[region],height[region],z[region],a[:,first:first+1537:8]/(2*np.pi),r[::8])
        # Use the sampled terrain and heat mask to settle actual angular scree
        # on the surface, keeping the luminous channels unobstructed.
        candidates = rng.integers([330,first+23],[1255,first+1512],size=(3900,2))
        points = []
        for i,j in candidates:
            if heat[i,j]>.04 or rng.random()>.17+talus[i,j]*.47:
                continue
            size = .0025+.014*rng.random()**3
            if outcrop[i,j]>.022: size*=1.65
            points.append([x[i,j],height[i,j],z[i,j],size,*rock[i,j]])
        np.asarray(points,dtype='<f4').tofile(out/f'{name}-scree.bin')
        path = slice(first,first+1537,8)
        f = np.linspace(0,1,6,dtype='f')[:,None]
        mesh(name+'Edge','Edge',x[-1,path],f*height[-1,path],z[-1,path],a[:,path]/np.pi,f)
        mesh(name+'Floor','Edge',x[region][::160],0,z[region][::160],0,0,True)
    return (np.r_[x[::-8,1536],x[8::8,0]], np.r_[height[::-8,1536],height[8::8,0]])


def bake_section(axis, roof):
    left,right=axis[0],axis[-1]
    x = np.linspace(left,right,2048,dtype='f')[None,:]
    y = np.linspace(0,.82,896,dtype='f')[:,None]
    grain=noise(x*567,y*534)
    fragments=noise(102*x,102*y)
    folded = y-.28*np.exp(-4.3*(x+.035)**2)*fade(y,-.05,.72)
    folded += .016*noise(4*x,3*y)+.005*noise(16*x,12*y)+.0015*fragments
    folded += .011*np.tanh((x+.41+.36*y)*127)
    band=folded*42+4*noise(1.7*x,y*1.1)
    palette=np.array([[72,61,56],[139,111,85],[61,60,61],[104,96,88],[86,69,55],
                      [155,133,109],[59,54,54],[114,87,68],[79,76,73],[57,53,50]])
    rock=palette[np.floor(band).astype(int)%len(palette)].astype('f')
    bedding=.78+.12*np.sin(band*6.28)+.075*np.cos(band*18.85)
    cracks=np.exp(-np.abs(noise(34*x+13*y,12*y)+.12*fragments)*11)
    rock *= np.clip(bedding+.14*grain+.11*fragments-.28*cracks,.18,1.45)[...,None]
    chamber = 1-((x+.031+.014*noise(12*x,10*y))/.286)**2-((y-.145+.013*noise(11*x,13*y))/.084)**2
    # The reservoir continues below the cutaway. Keep its roof and shoulders,
    # then open a wide, irregular feeder all the way through the lower edge.
    neck = .182 + .026*fade(y,.015,.11) + .014*noise(4,21*y)
    root = x+.023+.018*noise(x*9,13*y)+.005*noise(34*x,41*y)
    feeder = np.minimum((neck-np.abs(root))/.048, (.14-y)/.038)
    chamber = np.maximum(chamber,feeder)
    vent = .018+.013*fade(y,.39,.56)+.008*np.sin(28*y)+.005*noise(18*y,1)
    # Align the upper shaft with the crater and root every branch in the
    # actual conduit cross-section, including where the lower walls curve.
    center = (.016*np.sin(15*y)+.006*noise(14*y,16))*(1-fade(y,.25,.395))
    vent = np.maximum(vent,.015)
    field = np.maximum(chamber, np.minimum((vent-np.abs(x-center))/.022,(y-.14)*55))
    for side, base, span, slope in [(-1,.216,.425,.34),(1,.291,.36,.19),(-1,.395,.185,.53),(1,.135,.49,.30)]:
        distance=(x-center)*side
        path=base+slope*distance+.009*noise(distance*19,base*100)+.006*np.sin(48*distance)
        branch = (.011*(1-distance/span)-np.abs(y-path))/.012
        field=np.maximum(field,np.where((distance>=-.008)&(distance<=span),branch,-5))
    field += .075*fragments+.035*grain
    radiance=np.exp(np.minimum(field,0)*2.5)
    rock = mix(rock,np.array([222,66,8]),radiance*.85)
    heat=fade(field,-.05,.28)*(.67+.33*fade(field,.1,.76))
    save_maps('Section',rock,heat,fragments*.55+grain*.36)
    f=np.linspace(0,1,105,dtype='f')[:,None]
    u=(axis-left)/(right-left)
    v=roof*f/.82
    inset=map_coordinates(heat,[v*895,np.broadcast_to(u,v.shape)*2047],order=1)
    depth=(.023*inset+.002*noise(80*u,57*v))*fade(f,0,.08)*(1-fade(f,.88,1))
    mesh('Cut','Section',axis,f*roof,depth,u,v,True)


bake_section(*bake_slope())
(out/'meshes.json').write_text(json.dumps(meshes))
