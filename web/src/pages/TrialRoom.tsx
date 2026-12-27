import { AnimatePresence, motion } from 'motion/react'
import { Camera, CameraOff, Download, Eye, EyeOff, ImageUp, Plus, RefreshCw, Shirt, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { MagneticButton } from '../components/buttons/MagneticButton'
import { RingsLoader } from '../components/RingsLoader'
import { useToast } from '../components/Toast'
import { api, ApiError, designs, looks, store, tryon, wardrobe, type FitResult, type GarmentSize, type LookSuggestion, type SavedLook, type StyleProfile } from '../lib/api'
import { onWhite, renderDesign } from '../lib/design/render'
import { useMe } from '../lib/auth'
import { cn } from '../lib/cn'
import { Compositor, type Look } from '../lib/compositor'
import { pasteBack } from '../lib/pasteBack'
import { backTexture, buildRig, ThighTracker, type Fit, type Garment } from '../lib/garmentWarp'
import { bodyOf, lerpShape, sizeShapes, ZONE_COLOUR, type BodyCm, type SizeShape } from '../lib/sizeFit'
import { FacingTracker } from '../lib/facing'
import { AccessoryRenderer, ACC_SAMPLES, faceOf, FACE_ROLES, HAND_ROLES, handsOf, loadFace, loadHands, loadImg, type Accessory } from '../lib/accessories'
import { anchorOf, HairColourer, hasMakeup, MakeupRenderer, NO_MAKEUP, type HairSettings, type MakeupSettings } from '../lib/makeup'
import { LookPanel } from '../components/LookPanel'
import { AccessoryPanel } from '../components/AccessoryPanel'
import type { FaceLandmarker, HandLandmarker } from '@mediapipe/tasks-vision'
import { loadLiveSegmenter, loadPose, segmentStill, warmStillSegmenter, Smoother, tryOnPoseModel, type LiveSegmenter } from '../lib/pose'
import { useCamera } from '../lib/useCamera'
import { useFeatures } from '../lib/features'
import { useCommon, useT, words } from '../lib/i18n'

const W = words({
  en: {
    noProductPhoto: 'This product has no photo to try on yet.', noProduct: "We couldn't load that product.", noPiecePhoto: 'That piece has no picture to try on.',
    signInWardrobe: 'Sign in to try on clothes from your wardrobe.', noDesign: "That design wasn't found, or it isn't published.", badLookLink: "That look link isn't complete.",
    noSavedLook: 'That saved look was not found.', signInLooks: 'Sign in to open your saved looks.', lookName: '{name} look', myLook: 'My look',
    lookSaved: 'Look saved. Find it in Complete Look.', lookNotSaved: "We couldn't save the look.", badPhoto: "We couldn't read that photo. Try another one.",
    noFaceTracker: "The face tracker couldn't load.", noHandTracker: "The hand tracker couldn't load.", noBodyTracker: "The body tracker couldn't load. Reload the page to try again.",
    backAdded: 'Back photo added. Turn around to see it.', from: 'From {source}', badLink: "We couldn't open that link.", photoSaved: 'Photo saved to your device',
    kicker: 'Live Trial Room', title1: 'Upload a cloth.', title2: 'See it on you.',
    device: 'Your camera never leaves this device. Photos you upload and cloth photos are used in memory and not stored.',
    railLabel: 'Your clothes and accessories', tabsLabel: 'What to try on', 'tab.clothes': 'Clothes', 'tab.accessories': 'Accessories', 'tab.look': 'Hair & makeup',
    yourClothes: 'Your clothes', cutting: 'Cutting out', upload: 'Upload a cloth photo', uploadHint: 'One item, front view, plain background',
    pasteLink: 'Or paste a product link from any store', fetching: 'Fetching', add: 'Add', getLens: 'Get the FitVerse Lens browser extension', sample: 'Or try a sample',
    'sample.kurta': 'Marigold kurta', 'sample.tee': 'Indigo tee', 'sample.dress': 'Polka dress', trySample: 'Try the {name}', youWearing: 'You wearing the {name}',
    cameraView: 'Camera view', ready: 'Ready: {name}', pickFirst: 'Pick a cloth, then turn on the camera', standBack: 'Stand back so your shoulders and hips are in view.',
    camOn: 'Turn on camera', usePhoto: 'Use a photo of me instead', camDenied: 'Camera permission is off. Allow it in the address bar, or use a photo.',
    storeBlocked: "This store doesn't let other websites open its pages.", copySteps: 'On the store page, right-click the product picture and choose Copy image, then press Ctrl+V here. On a phone, save the picture and upload it above.',
    dropHint: 'You can also paste a picture (Ctrl+V) or drop one here.', pasted: 'Pasted picture', camMissing: "Your computer isn't showing any camera right now. If it has one: press the camera key on the keyboard (if there is one) or slide open the cover, check Windows Settings → Bluetooth & devices → Cameras, or restart the computer. The camera turns on by itself once it appears, or use a photo of you.",
    camBusy: 'Your camera is busy or switched off. Close other apps using it (Zoom, Teams, Meet), or turn camera access on in Windows Settings → Privacy → Camera, then try again.', camRetry: 'Try the camera again',
    lensWaiting: 'Getting your picture from FitVerse Lens…', lensMissing: "FitVerse Lens didn't send a picture. Right-click the product again.", shared: 'Shared picture',
    camNone: "We couldn't open a camera on this device. Use a photo instead.", holdBefore: 'Hold for before', tracking: 'Tracking you',
    trackStarting: 'Starting body tracking…', trackLost: 'Step back so we can see your shoulders and hips', pickLeft: 'Pick a cloth on the left',
    facing: 'Facing the camera', backView: 'Back view', turnedLeft: 'Turned {n}° to your left', turnedRight: 'Turned {n}° to your right', generating: 'Generating',
    queue: 'In the queue: {n} ahead of you', drawing: 'Drawing you in this cloth on the GPU…', aiProgress: 'Realistic try-on progress',
    meanwhile: 'You can keep trying clothes on meanwhile.', aiAlt: 'Photo-realistic picture of you wearing the {name}', cloth: 'cloth',
    fit: 'Fit', snug: 'Snug', loose: 'Loose', regular: 'Regular', length: 'Length', sleeves: 'Sleeves',
    'sleeve.auto': 'Auto', 'sleeve.short': 'Short', 'sleeve.long': 'Long', 'sleeve.none': 'None',
    changeBack: 'Change back photo', addBack: 'Add a photo of the back', backShown: 'Shown when you turn around.',
    backShownFabric: 'Shown when you turn around; until then the back uses the garment’s own fabric.',
    realism: 'Realism', light: 'Real room light', hands: 'Hands in front', physics: 'Cloth physics', hideCloth: 'Hide the cloth', showCloth: 'Show the cloth',
    switchCam: 'Switch camera', closePhoto: 'Close the photo', camOff: 'Turn off camera', aiType: 'Garment type for the realistic photo',
    viewSwitch: 'Show the realistic picture or the live view', viewReal: 'Realistic', viewLive: 'Live',
    aiTop: 'Top / shirt', aiDress: 'Kurta / dress', aiPants: 'Pants / skirt', quality: 'Quality', fast: 'Fast', best: 'Best quality', auto: 'Auto when I stand still',
    making: 'Making it realistic…', makeReal: 'Make it photo-realistic (AI)', min1: 'About 1 minute.', min15: 'About 1½ minutes.',
    bestIn: 'Best in one fitted layer (no open jacket), standing straight.', signInAi: 'Sign in to make a photo-realistic picture with AI.',
    wantFit: 'Want to know if it <b>fits</b>, not just how it looks? Save your measurements with Body Scan.', createProfile: 'Create your fit profile',
    sizeOnYou: 'Size on you', sizeHow: "Each size is drawn to its real measurements on your body.", sizeBest: 'Best for you', fitMap: 'Fit map', compare: 'Compare', compareWith: 'Compare with', divider: 'Divider', zoneSnug: 'Snug', zoneIdeal: 'Just right', zoneLoose: 'Loose', sizeSignIn: 'Sign in and save your measurements to see each size on you.', sizeScan: 'Do a Body Scan to see each size on you.', sizeNoChart: "This product has no size chart, so it's shown at a regular fit.", sizeLoading: 'Checking your sizes…', inSize: '{name} in size {size}', signIn: 'Sign in', doScan: 'Body Scan',
  },
  ta: {
    noProductPhoto: 'இந்தப் பொருளுக்கு அணிந்து பார்க்க இன்னும் படம் இல்லை.', noProduct: 'அந்தப் பொருளை ஏற்ற முடியவில்லை.', noPiecePhoto: 'அந்த ஆடைக்கு அணிந்து பார்க்கப் படம் இல்லை.',
    signInWardrobe: 'உங்கள் அலமாரியிலுள்ள ஆடைகளை அணிந்து பார்க்க உள்நுழையுங்கள்.', noDesign: 'அந்த டிசைன் கிடைக்கவில்லை, அல்லது வெளியிடப்படவில்லை.', badLookLink: 'அந்தத் தோற்ற இணைப்பு முழுமையாக இல்லை.',
    noSavedLook: 'சேமித்த அந்தத் தோற்றம் கிடைக்கவில்லை.', signInLooks: 'சேமித்த தோற்றங்களைத் திறக்க உள்நுழையுங்கள்.', lookName: '{name} தோற்றம்', myLook: 'என் தோற்றம்',
    lookSaved: 'தோற்றம் சேமிக்கப்பட்டது. முழுத் தோற்றம் பக்கத்தில் காணலாம்.', lookNotSaved: 'தோற்றத்தைச் சேமிக்க முடியவில்லை.', badPhoto: 'அந்தப் படத்தைப் படிக்க முடியவில்லை. வேறொன்றை முயலுங்கள்.',
    noFaceTracker: 'முகம் கண்காணிப்பு ஏற்றப்படவில்லை.', noHandTracker: 'கை கண்காணிப்பு ஏற்றப்படவில்லை.', noBodyTracker: 'உடல் கண்காணிப்பு ஏற்றப்படவில்லை. பக்கத்தை மீண்டும் ஏற்றி முயலுங்கள்.',
    backAdded: 'பின்பக்கப் படம் சேர்க்கப்பட்டது. பார்க்கத் திரும்புங்கள்.', from: '{source}-இலிருந்து', badLink: 'அந்த இணைப்பைத் திறக்க முடியவில்லை.', photoSaved: 'படம் உங்கள் சாதனத்தில் சேமிக்கப்பட்டது',
    kicker: 'லைவ் டிரையல் ரூம்', title1: 'ஆடையின் படத்தைப் பதிவேற்றுங்கள்.', title2: 'உங்கள் மீது பாருங்கள்.',
    device: 'உங்கள் கேமரா காட்சி இந்தச் சாதனத்தை விட்டு வெளியே போவதில்லை. நீங்கள் பதிவேற்றும் படங்களும் ஆடைப் படங்களும் நினைவகத்தில் மட்டும் பயன்படுத்தப்படுகின்றன, சேமிக்கப்படுவதில்லை.',
    railLabel: 'உங்கள் ஆடைகளும் அணிகலன்களும்', tabsLabel: 'எதை அணிந்து பார்க்க', 'tab.clothes': 'ஆடைகள்', 'tab.accessories': 'அணிகலன்கள்', 'tab.look': 'முடி & மேக்கப்',
    yourClothes: 'உங்கள் ஆடைகள்', cutting: 'பிரிக்கிறது', upload: 'ஆடையின் படத்தைப் பதிவேற்று', uploadHint: 'ஒரே ஆடை, முன்பக்கம், வெற்றுப் பின்னணி',
    pasteLink: 'அல்லது எந்தக் கடையின் பொருள் இணைப்பையும் ஒட்டுங்கள்', fetching: 'பெறுகிறது', add: 'சேர்', getLens: 'FitVerse லென்ஸ் உலாவி நீட்டிப்பைப் பெறுங்கள்', sample: 'அல்லது மாதிரியை முயலுங்கள்',
    'sample.kurta': 'சாமந்தி நிறக் குர்தா', 'sample.tee': 'இண்டிகோ டி-சர்ட்', 'sample.dress': 'புள்ளி டிரஸ்', trySample: '{name} அணிந்து பார்', youWearing: '{name} அணிந்த நீங்கள்',
    cameraView: 'கேமரா காட்சி', ready: 'தயார்: {name}', pickFirst: 'ஓர் ஆடையைத் தேர்ந்தெடுத்து, கேமராவை இயக்குங்கள்', standBack: 'தோள்களும் ஹிப்பும் தெரியும்படி பின்னால் நில்லுங்கள்.',
    camOn: 'கேமராவை இயக்கு', usePhoto: 'பதிலாக என் படத்தைப் பயன்படுத்து', camDenied: 'கேமரா அனுமதி முடக்கப்பட்டுள்ளது. முகவரிப் பட்டியில் அனுமதியுங்கள், அல்லது படத்தைப் பயன்படுத்துங்கள்.',
    storeBlocked: 'இந்தக் கடை மற்ற இணையதளங்கள் தன் பக்கங்களைத் திறக்க அனுமதிப்பதில்லை.', copySteps: 'கடையின் பக்கத்தில் பொருளின் படத்தில் வலது-கிளிக் செய்து "Copy image" தேர்ந்தெடுங்கள், பிறகு இங்கே Ctrl+V அழுத்துங்கள். போனில், படத்தைச் சேமித்து மேலே பதிவேற்றுங்கள்.',
    dropHint: 'படத்தை ஒட்டலாம் (Ctrl+V) அல்லது இங்கே இழுத்துப் போடலாம்.', pasted: 'ஒட்டிய படம்', camMissing: 'உங்கள் கணினியில் இப்போது எந்தக் கேமராவும் தெரியவில்லை. கேமரா இருந்தால்: விசைப்பலகையில் கேமரா விசையை அழுத்துங்கள் (இருந்தால்) அல்லது மூடியைத் திறங்கள், Windows Settings → Bluetooth & devices → Cameras-ஐப் பாருங்கள், அல்லது கணினியை மீண்டும் தொடங்குங்கள். கேமரா தெரிந்தவுடன் தானாக இயங்கும்; அல்லது உங்கள் படத்தைப் பயன்படுத்துங்கள்.',
    camBusy: 'கேமரா வேறு செயலியில் பயன்பாட்டில் உள்ளது அல்லது அணைக்கப்பட்டுள்ளது. Zoom, Teams, Meet போன்றவற்றை மூடுங்கள், அல்லது Windows Settings → Privacy → Camera-வில் அனுமதியை இயக்குங்கள், பிறகு மீண்டும் முயலுங்கள்.', camRetry: 'கேமராவை மீண்டும் முயலுங்கள்',
    lensWaiting: 'FitVerse லென்ஸிலிருந்து உங்கள் படத்தைப் பெறுகிறது…', lensMissing: 'FitVerse லென்ஸ் படத்தை அனுப்பவில்லை. பொருளின் மீது மீண்டும் வலது-கிளிக் செய்யுங்கள்.', shared: 'பகிர்ந்த படம்',
    camNone: 'இந்தச் சாதனத்தில் கேமராவைத் திறக்க முடியவில்லை. பதிலாகப் படத்தைப் பயன்படுத்துங்கள்.', holdBefore: 'முன்பு எப்படி — அழுத்திப் பிடி', tracking: 'உங்களைக் கண்காணிக்கிறது',
    trackStarting: 'உடல் கண்காணிப்பு தொடங்குகிறது…', trackLost: 'தோள்களும் ஹிப்பும் தெரியும்படி பின்னால் செல்லுங்கள்', pickLeft: 'இடப்பக்கம் ஓர் ஆடையைத் தேர்ந்தெடுங்கள்',
    facing: 'கேமராவைப் பார்த்தபடி', backView: 'பின்பக்கக் காட்சி', turnedLeft: 'உங்கள் இடப்பக்கம் {n}° திரும்பியுள்ளீர்கள்', turnedRight: 'உங்கள் வலப்பக்கம் {n}° திரும்பியுள்ளீர்கள்', generating: 'உருவாக்குகிறது',
    queue: 'வரிசையில்: உங்களுக்கு முன் {n} பேர்', drawing: 'இந்த ஆடையில் உங்களை GPU-வில் வரைகிறது…', aiProgress: 'உண்மைத் தோற்ற முயற்சியின் முன்னேற்றம்',
    meanwhile: 'அதுவரை மற்ற ஆடைகளை அணிந்து பார்க்கலாம்.', aiAlt: '{name} அணிந்த உங்களின் உண்மையான தோற்றப் படம்', cloth: 'ஆடை',
    fit: 'ஃபிட்', snug: 'இறுக்கம்', loose: 'தளர்வு', regular: 'சாதாரணம்', length: 'நீளம்', sleeves: 'கைகள்',
    'sleeve.auto': 'தானாக', 'sleeve.short': 'அரைக்கை', 'sleeve.long': 'முழுக்கை', 'sleeve.none': 'கை இல்லை',
    changeBack: 'பின்பக்கப் படத்தை மாற்று', addBack: 'பின்பக்கப் படத்தைச் சேர்', backShown: 'நீங்கள் திரும்பும்போது காட்டப்படும்.',
    backShownFabric: 'நீங்கள் திரும்பும்போது காட்டப்படும்; அதுவரை பின்பக்கம் ஆடையின் துணியையே பயன்படுத்தும்.',
    realism: 'உண்மைத்தன்மை', light: 'அறையின் உண்மையான ஒளி', hands: 'கைகள் முன்னால்', physics: 'துணி அசைவு', hideCloth: 'ஆடையை மறை', showCloth: 'ஆடையைக் காட்டு',
    switchCam: 'கேமராவை மாற்று', closePhoto: 'படத்தை மூடு', camOff: 'கேமராவை அணை', aiType: 'உண்மைத் தோற்றப் படத்துக்கான ஆடை வகை',
    viewSwitch: 'யதார்த்தப் படமா நேரடிக் காட்சியா', viewReal: 'யதார்த்தம்', viewLive: 'நேரடி',
    aiTop: 'மேலாடை / சட்டை', aiDress: 'குர்தா / டிரஸ்', aiPants: 'பேண்ட் / பாவாடை', quality: 'தரம்', fast: 'விரைவு', best: 'சிறந்த தரம்', auto: 'அசையாமல் நின்றால் தானாக',
    making: 'உண்மையாக்குகிறது…', makeReal: 'உண்மையான படமாக்கு (AI)', min1: 'சுமார் 1 நிமிடம்.', min15: 'சுமார் 1½ நிமிடம்.',
    bestIn: 'உடலோடு ஒட்டிய ஒரே அடுக்கு ஆடையில் (திறந்த ஜாக்கெட் இல்லாமல்), நேராக நின்றால் சிறப்பு.', signInAi: 'AI மூலம் உண்மையான படம் உருவாக்க உள்நுழையுங்கள்.',
    wantFit: 'எப்படித் தெரிகிறது என்பது மட்டுமல்ல, <b>பொருந்துமா</b> என்றும் அறிய வேண்டுமா? பாடி ஸ்கேன் மூலம் உங்கள் அளவுகளைச் சேமியுங்கள்.', createProfile: 'உங்கள் ஃபிட் சுயவிவரத்தை உருவாக்கு',
    sizeOnYou: 'உங்கள் மீது அளவு', sizeHow: 'ஒவ்வொரு அளவும் அதன் உண்மையான அளவீடுகளின்படி உங்கள் உடலில் வரையப்படுகிறது.', sizeBest: 'உங்களுக்குச் சிறந்தது', fitMap: 'ஃபிட் வரைபடம்', compare: 'ஒப்பிடு', compareWith: 'இதனுடன் ஒப்பிடு', divider: 'பிரிப்புக் கோடு', zoneSnug: 'இறுக்கம்', zoneIdeal: 'சரியாக உள்ளது', zoneLoose: 'தளர்வு', sizeSignIn: 'ஒவ்வொரு அளவையும் உங்கள் மீது பார்க்க, உள்நுழைந்து உங்கள் அளவுகளைச் சேமியுங்கள்.', sizeScan: 'ஒவ்வொரு அளவையும் உங்கள் மீது பார்க்க, பாடி ஸ்கேன் செய்யுங்கள்.', sizeNoChart: 'இந்தப் பொருளுக்கு அளவு அட்டவணை இல்லை, அதனால் சாதாரண ஃபிட்டில் காட்டப்படுகிறது.', sizeLoading: 'உங்கள் அளவுகளைச் சரிபார்க்கிறது…', inSize: '{name}, அளவு {size}', signIn: 'உள்நுழை', doScan: 'பாடி ஸ்கேன்',
  },
  hi: {
    noProductPhoto: 'इस प्रोडक्ट की पहनकर देखने लायक फ़ोटो अभी नहीं है।', noProduct: 'यह प्रोडक्ट लोड नहीं हो पाया।', noPiecePhoto: 'इस कपड़े की पहनकर देखने लायक तस्वीर नहीं है।',
    signInWardrobe: 'अपनी अलमारी के कपड़े पहनकर देखने के लिए साइन इन करें।', noDesign: 'यह डिज़ाइन नहीं मिला, या प्रकाशित नहीं है।', badLookLink: 'यह लुक लिंक अधूरा है।',
    noSavedLook: 'सेव किया यह लुक नहीं मिला।', signInLooks: 'अपने सेव किए लुक खोलने के लिए साइन इन करें।', lookName: '{name} लुक', myLook: 'मेरा लुक',
    lookSaved: 'लुक सेव हो गया। इसे पूरा लुक में देखें।', lookNotSaved: 'लुक सेव नहीं हो पाया।', badPhoto: 'यह फ़ोटो पढ़ी नहीं जा सकी। कोई दूसरी आज़माएँ।',
    noFaceTracker: 'चेहरा पहचानने वाला टूल लोड नहीं हुआ।', noHandTracker: 'हाथ पहचानने वाला टूल लोड नहीं हुआ।', noBodyTracker: 'शरीर पहचानने वाला टूल लोड नहीं हुआ। पेज दोबारा लोड करके कोशिश करें।',
    backAdded: 'पीछे की फ़ोटो जुड़ गई। देखने के लिए घूमें।', from: '{source} से', badLink: 'यह लिंक नहीं खुल पाया।', photoSaved: 'फ़ोटो आपके डिवाइस में सेव हो गई',
    kicker: 'लाइव ट्रायल रूम', title1: 'कपड़े की फ़ोटो अपलोड करें।', title2: 'खुद पर देखें।',
    device: 'आपका कैमरा इस डिवाइस से बाहर नहीं जाता। आपकी अपलोड की गई फ़ोटो और कपड़ों की फ़ोटो सिर्फ़ मेमोरी में इस्तेमाल होती हैं और सेव नहीं होतीं।',
    railLabel: 'आपके कपड़े और एक्सेसरी', tabsLabel: 'क्या पहनकर देखें', 'tab.clothes': 'कपड़े', 'tab.accessories': 'एक्सेसरी', 'tab.look': 'बाल और मेकअप',
    yourClothes: 'आपके कपड़े', cutting: 'अलग किया जा रहा है', upload: 'कपड़े की फ़ोटो अपलोड करें', uploadHint: 'एक कपड़ा, सामने से, सादी पृष्ठभूमि',
    pasteLink: 'या किसी भी दुकान का प्रोडक्ट लिंक चिपकाएँ', fetching: 'लाया जा रहा है', add: 'जोड़ें', getLens: 'FitVerse लेंस ब्राउज़र एक्सटेंशन पाएँ', sample: 'या कोई नमूना आज़माएँ',
    'sample.kurta': 'गेंदे के रंग का कुर्ता', 'sample.tee': 'इंडिगो टी-शर्ट', 'sample.dress': 'पोल्का ड्रेस', trySample: '{name} पहनकर देखें', youWearing: '{name} पहने हुए आप',
    cameraView: 'कैमरा दृश्य', ready: 'तैयार: {name}', pickFirst: 'कोई कपड़ा चुनें, फिर कैमरा चालू करें', standBack: 'पीछे खड़े हों ताकि आपके कंधे और कूल्हे दिखें।',
    camOn: 'कैमरा चालू करें', usePhoto: 'इसके बजाय मेरी फ़ोटो इस्तेमाल करें', camDenied: 'कैमरे की अनुमति बंद है। एड्रेस बार में अनुमति दें, या फ़ोटो इस्तेमाल करें।',
    storeBlocked: 'यह दुकान दूसरी वेबसाइटों को अपने पेज खोलने नहीं देती।', copySteps: 'दुकान के पेज पर प्रोडक्ट की फ़ोटो पर राइट-क्लिक करके "Copy image" चुनें, फिर यहाँ Ctrl+V दबाएँ। फ़ोन पर फ़ोटो सेव करके ऊपर अपलोड करें।',
    dropHint: 'आप फ़ोटो चिपका (Ctrl+V) भी सकते हैं या यहाँ खींचकर छोड़ सकते हैं।', pasted: 'चिपकाई गई फ़ोटो', camMissing: 'आपके कंप्यूटर में अभी कोई कैमरा नहीं दिख रहा। अगर कैमरा है तो: कीबोर्ड पर कैमरा वाली की दबाएँ (अगर हो) या कवर खोलें, Windows Settings → Bluetooth & devices → Cameras देखें, या कंप्यूटर रीस्टार्ट करें। कैमरा दिखते ही अपने-आप चालू हो जाएगा, या अपनी फ़ोटो इस्तेमाल करें।',
    camBusy: 'कैमरा किसी दूसरे ऐप में चल रहा है या बंद है। Zoom, Teams, Meet जैसे ऐप बंद करें, या Windows Settings → Privacy → Camera में अनुमति चालू करें, फिर दोबारा कोशिश करें।', camRetry: 'कैमरा दोबारा आज़माएँ',
    lensWaiting: 'FitVerse लेंस से आपकी फ़ोटो लाई जा रही है…', lensMissing: 'FitVerse लेंस ने फ़ोटो नहीं भेजी। प्रोडक्ट पर दोबारा राइट-क्लिक करें।', shared: 'शेयर की गई फ़ोटो',
    camNone: 'इस डिवाइस पर कैमरा नहीं खुल पाया। इसके बजाय फ़ोटो इस्तेमाल करें।', holdBefore: 'पहले कैसा था — दबाकर रखें', tracking: 'आपको ट्रैक किया जा रहा है',
    trackStarting: 'शरीर की ट्रैकिंग शुरू हो रही है…', trackLost: 'पीछे हटें ताकि हम आपके कंधे और कूल्हे देख सकें', pickLeft: 'बाईं ओर से कोई कपड़ा चुनें',
    facing: 'कैमरे की ओर', backView: 'पीछे का दृश्य', turnedLeft: 'अपनी बाईं ओर {n}° घूमे', turnedRight: 'अपनी दाईं ओर {n}° घूमे', generating: 'बनाया जा रहा है',
    queue: 'कतार में: आपसे पहले {n}', drawing: 'GPU पर आपको इस कपड़े में बनाया जा रहा है…', aiProgress: 'असली जैसे ट्राई-ऑन की प्रगति',
    meanwhile: 'तब तक आप दूसरे कपड़े पहनकर देख सकते हैं।', aiAlt: '{name} पहने हुए आपकी असली जैसी तस्वीर', cloth: 'कपड़ा',
    fit: 'फ़िट', snug: 'तंग', loose: 'ढीला', regular: 'सामान्य', length: 'लंबाई', sleeves: 'आस्तीन',
    'sleeve.auto': 'अपने-आप', 'sleeve.short': 'छोटी', 'sleeve.long': 'लंबी', 'sleeve.none': 'बिना आस्तीन',
    changeBack: 'पीछे की फ़ोटो बदलें', addBack: 'पीछे की फ़ोटो जोड़ें', backShown: 'घूमने पर दिखेगी।',
    backShownFabric: 'घूमने पर दिखेगी; तब तक पीछे का हिस्सा कपड़े के अपने रंग-ढंग से बनेगा।',
    realism: 'असलीपन', light: 'कमरे की असली रोशनी', hands: 'हाथ सामने', physics: 'कपड़े की हलचल', hideCloth: 'कपड़ा छिपाएँ', showCloth: 'कपड़ा दिखाएँ',
    switchCam: 'कैमरा बदलें', closePhoto: 'फ़ोटो बंद करें', camOff: 'कैमरा बंद करें', aiType: 'असली जैसी फ़ोटो के लिए कपड़े का प्रकार',
    viewSwitch: 'असली जैसी तस्वीर या लाइव दृश्य', viewReal: 'असली जैसी', viewLive: 'लाइव',
    aiTop: 'टॉप / शर्ट', aiDress: 'कुर्ता / ड्रेस', aiPants: 'पैंट / स्कर्ट', quality: 'क्वालिटी', fast: 'तेज़', best: 'सबसे अच्छी क्वालिटी', auto: 'स्थिर खड़े होने पर अपने-आप',
    making: 'असली जैसा बनाया जा रहा है…', makeReal: 'असली जैसी फ़ोटो बनाएँ (AI)', min1: 'लगभग 1 मिनट।', min15: 'लगभग 1½ मिनट।',
    bestIn: 'एक फ़िट परत में (खुली जैकेट के बिना), सीधे खड़े होने पर सबसे अच्छा।', signInAi: 'AI से असली जैसी फ़ोटो बनाने के लिए साइन इन करें।',
    wantFit: 'सिर्फ़ कैसा दिखता है नहीं, यह भी जानना है कि <b>फ़िट</b> होगा या नहीं? बॉडी स्कैन से अपने नाप सेव करें।', createProfile: 'अपनी फ़िट प्रोफ़ाइल बनाएँ',
    sizeOnYou: 'आप पर साइज़', sizeHow: 'हर साइज़ उसके असली नाप से आपके शरीर पर दिखाया गया है।', sizeBest: 'आपके लिए सबसे अच्छा', fitMap: 'फ़िट मैप', compare: 'तुलना करें', compareWith: 'इससे तुलना करें', divider: 'बीच की रेखा', zoneSnug: 'तंग', zoneIdeal: 'बिल्कुल सही', zoneLoose: 'ढीला', sizeSignIn: 'हर साइज़ अपने ऊपर देखने के लिए साइन इन करें और अपने नाप सेव करें।', sizeScan: 'हर साइज़ अपने ऊपर देखने के लिए बॉडी स्कैन करें।', sizeNoChart: 'इस प्रोडक्ट का साइज़ चार्ट नहीं है, इसलिए इसे सामान्य फ़िट में दिखाया गया है।', sizeLoading: 'आपके नाप देखे जा रहे हैं…', inSize: '{name}, साइज़ {size}', signIn: 'साइन इन करें', doScan: 'बॉडी स्कैन',
  },
  te: {
    noProductPhoto: 'ఈ ఉత్పత్తికి ట్రై చేయడానికి ఇంకా ఫోటో లేదు.', noProduct: 'ఆ ఉత్పత్తిని లోడ్ చేయలేకపోయాము.', noPiecePhoto: 'ఆ దుస్తుకు ట్రై చేయడానికి చిత్రం లేదు.',
    signInWardrobe: 'మీ వార్డ్‌రోబ్ దుస్తులు ట్రై చేయడానికి సైన్ ఇన్ చేయండి.', noDesign: 'ఆ డిజైన్ దొరకలేదు, లేదా అది ప్రచురించబడలేదు.', badLookLink: 'ఆ లుక్ లింక్ పూర్తిగా లేదు.',
    noSavedLook: 'సేవ్ చేసిన ఆ లుక్ దొరకలేదు.', signInLooks: 'మీరు సేవ్ చేసిన లుక్‌లు తెరవడానికి సైన్ ఇన్ చేయండి.', lookName: '{name} లుక్', myLook: 'నా లుక్',
    lookSaved: 'లుక్ సేవ్ అయింది. పూర్తి లుక్‌లో చూడండి.', lookNotSaved: 'లుక్ సేవ్ చేయలేకపోయాము.', badPhoto: 'ఆ ఫోటో చదవలేకపోయాము. వేరేది ప్రయత్నించండి.',
    noFaceTracker: 'ముఖ ట్రాకర్ లోడ్ కాలేదు.', noHandTracker: 'చేతి ట్రాకర్ లోడ్ కాలేదు.', noBodyTracker: 'శరీర ట్రాకర్ లోడ్ కాలేదు. మళ్ళీ ప్రయత్నించడానికి పేజీని రీలోడ్ చేయండి.',
    backAdded: 'వెనుక ఫోటో చేర్చబడింది. చూడటానికి వెనక్కి తిరగండి.', from: '{source} నుండి', badLink: 'ఆ లింక్ తెరవలేకపోయాము.', photoSaved: 'ఫోటో మీ పరికరంలో సేవ్ అయింది',
    kicker: 'లైవ్ ట్రయల్ రూమ్', title1: 'దుస్తుల ఫోటో అప్‌లోడ్ చేయండి.', title2: 'మీపై చూడండి.',
    device: 'మీ కెమెరా దృశ్యం ఈ పరికరం దాటి బయటకు వెళ్ళదు. మీరు అప్‌లోడ్ చేసే ఫోటోలు, దుస్తుల ఫోటోలు మెమరీలో మాత్రమే ఉపయోగించబడతాయి, నిల్వ చేయబడవు.',
    railLabel: 'మీ దుస్తులు, యాక్సెసరీలు', tabsLabel: 'ఏం ట్రై చేయాలి', 'tab.clothes': 'దుస్తులు', 'tab.accessories': 'యాక్సెసరీలు', 'tab.look': 'జుట్టు & మేకప్',
    yourClothes: 'మీ దుస్తులు', cutting: 'కత్తిరిస్తోంది', upload: 'దుస్తుల ఫోటో అప్‌లోడ్ చేయండి', uploadHint: 'ఒక వస్తువు, ముందు వైపు, సాదా నేపథ్యం',
    pasteLink: 'లేదా ఏ దుకాణం నుండైనా ఉత్పత్తి లింక్ పేస్ట్ చేయండి', fetching: 'తెస్తోంది', add: 'చేర్చండి', getLens: 'FitVerse Lens బ్రౌజర్ ఎక్స్‌టెన్షన్ పొందండి', sample: 'లేదా ఒక నమూనా ట్రై చేయండి',
    'sample.kurta': 'బంతిపూల రంగు కుర్తా', 'sample.tee': 'నీలిమందు రంగు టీ-షర్ట్', 'sample.dress': 'పోల్కా డాట్ డ్రెస్', trySample: '{name} ట్రై చేయండి', youWearing: '{name} ధరించిన మీరు',
    cameraView: 'కెమెరా దృశ్యం', ready: 'సిద్ధం: {name}', pickFirst: 'ఒక దుస్తు ఎంచుకుని, కెమెరా ఆన్ చేయండి', standBack: 'మీ భుజాలు, హిప్ కనిపించేలా వెనక్కి నిలబడండి.',
    camOn: 'కెమెరా ఆన్ చేయండి', usePhoto: 'బదులుగా నా ఫోటో వాడండి', camDenied: 'కెమెరా అనుమతి ఆఫ్‌లో ఉంది. అడ్రస్ బార్‌లో అనుమతించండి, లేదా ఫోటో వాడండి.',
    storeBlocked: 'ఈ దుకాణం ఇతర వెబ్‌సైట్లను తన పేజీలు తెరవనివ్వదు.', copySteps: 'దుకాణం పేజీలో ఉత్పత్తి ఫోటోపై రైట్-క్లిక్ చేసి "Copy image" ఎంచుకోండి, తర్వాత ఇక్కడ Ctrl+V నొక్కండి. ఫోన్‌లో ఫోటోను సేవ్ చేసి పైన అప్‌లోడ్ చేయండి.',
    dropHint: 'ఫోటోను పేస్ట్ (Ctrl+V) చేయవచ్చు లేదా ఇక్కడ లాగి వదలవచ్చు.', pasted: 'పేస్ట్ చేసిన ఫోటో', camMissing: 'మీ కంప్యూటర్‌లో ప్రస్తుతం ఏ కెమెరా కనిపించడం లేదు. కెమెరా ఉంటే: కీబోర్డ్‌పై కెమెరా కీ నొక్కండి (ఉంటే) లేదా కవర్ తెరవండి, Windows Settings → Bluetooth & devices → Cameras చూడండి, లేదా కంప్యూటర్‌ను రీస్టార్ట్ చేయండి. కెమెరా కనిపించగానే దానంతట అదే ఆన్ అవుతుంది, లేదా మీ ఫోటో వాడండి.',
    camBusy: 'కెమెరా వేరే యాప్‌లో వాడుకలో ఉంది లేదా ఆఫ్‌లో ఉంది. Zoom, Teams, Meet వంటివి మూసివేయండి, లేదా Windows Settings → Privacy → Camera లో అనుమతి ఆన్ చేయండి, తర్వాత మళ్లీ ప్రయత్నించండి.', camRetry: 'కెమెరాను మళ్లీ ప్రయత్నించండి',
    lensWaiting: 'FitVerse Lens నుండి మీ ఫోటో తెస్తోంది…', lensMissing: 'FitVerse Lens ఫోటో పంపలేదు. ఉత్పత్తిపై మళ్లీ రైట్-క్లిక్ చేయండి.', shared: 'షేర్ చేసిన ఫోటో',
    camNone: 'ఈ పరికరంలో కెమెరా తెరవలేకపోయాము. బదులుగా ఫోటో వాడండి.', holdBefore: 'ముందు ఎలా ఉందో చూడటానికి నొక్కి పట్టుకోండి', tracking: 'మిమ్మల్ని ట్రాక్ చేస్తోంది',
    trackStarting: 'శరీర ట్రాకింగ్ ప్రారంభమవుతోంది…', trackLost: 'మీ భుజాలు, హిప్ కనిపించేలా వెనక్కి జరగండి', pickLeft: 'ఎడమవైపు ఒక దుస్తు ఎంచుకోండి',
    facing: 'కెమెరా వైపు చూస్తున్నారు', backView: 'వెనుక దృశ్యం', turnedLeft: 'మీ ఎడమవైపు {n}° తిరిగారు', turnedRight: 'మీ కుడివైపు {n}° తిరిగారు', generating: 'తయారవుతోంది',
    queue: 'వరుసలో: మీ ముందు {n}', drawing: 'ఈ దుస్తులో మిమ్మల్ని GPUపై గీస్తోంది…', aiProgress: 'అసలు లాంటి ట్రై-ఆన్ పురోగతి',
    meanwhile: 'ఈలోగా మీరు దుస్తులు ట్రై చేస్తూ ఉండవచ్చు.', aiAlt: '{name} ధరించిన మీ అసలు లాంటి చిత్రం', cloth: 'దుస్తు',
    fit: 'ఫిట్', snug: 'బిగుతు', loose: 'వదులు', regular: 'సాధారణం', length: 'పొడవు', sleeves: 'చేతులు',
    'sleeve.auto': 'ఆటో', 'sleeve.short': 'పొట్టి', 'sleeve.long': 'పొడవు', 'sleeve.none': 'లేవు',
    changeBack: 'వెనుక ఫోటో మార్చండి', addBack: 'వెనుక వైపు ఫోటో చేర్చండి', backShown: 'మీరు వెనక్కి తిరిగినప్పుడు కనిపిస్తుంది.',
    backShownFabric: 'మీరు వెనక్కి తిరిగినప్పుడు కనిపిస్తుంది; అప్పటివరకు వెనుక భాగానికి దుస్తు బట్టనే వాడతాము.',
    realism: 'సహజత్వం', light: 'గదిలోని అసలు వెలుతురు', hands: 'చేతులు ముందు', physics: 'బట్ట కదలిక', hideCloth: 'దుస్తు దాచండి', showCloth: 'దుస్తు చూపించండి',
    switchCam: 'కెమెరా మార్చండి', closePhoto: 'ఫోటో మూసివేయండి', camOff: 'కెమెరా ఆఫ్ చేయండి', aiType: 'అసలు లాంటి ఫోటో కోసం దుస్తు రకం',
    viewSwitch: 'నిజమైనట్లు చిత్రం లేదా లైవ్ దృశ్యం', viewReal: 'నిజమైనట్లు', viewLive: 'లైవ్',
    aiTop: 'టాప్ / చొక్కా', aiDress: 'కుర్తా / డ్రెస్', aiPants: 'ప్యాంట్ / స్కర్ట్', quality: 'నాణ్యత', fast: 'వేగంగా', best: 'అత్యుత్తమ నాణ్యత', auto: 'నేను కదలకుండా ఉన్నప్పుడు ఆటోమేటిక్‌గా',
    making: 'అసలు లాగా చేస్తోంది…', makeReal: 'అసలు ఫోటో లాగా చేయండి (AI)', min1: 'సుమారు 1 నిమిషం.', min15: 'సుమారు 1½ నిమిషాలు.',
    bestIn: 'ఒకే బిగుతైన పొరలో (తెరిచిన జాకెట్ లేకుండా), నిటారుగా నిలబడితే ఉత్తమం.', signInAi: 'AIతో అసలు లాంటి చిత్రం చేయడానికి సైన్ ఇన్ చేయండి.',
    wantFit: 'ఎలా కనిపిస్తుందో మాత్రమే కాదు, <b>సరిపోతుందో</b> లేదో తెలుసుకోవాలా? బాడీ స్కాన్‌తో మీ కొలతలు సేవ్ చేయండి.', createProfile: 'మీ ఫిట్ ప్రొఫైల్ సృష్టించండి',
    sizeOnYou: 'మీపై సైజ్', sizeHow: 'ప్రతి సైజ్ దాని నిజమైన కొలతలతో మీ శరీరంపై చూపబడుతుంది.', sizeBest: 'మీకు ఉత్తమం', fitMap: 'ఫిట్ మ్యాప్', compare: 'పోల్చండి', compareWith: 'దీనితో పోల్చండి', divider: 'విభజన గీత', zoneSnug: 'బిగుతు', zoneIdeal: 'సరిగ్గా ఉంది', zoneLoose: 'వదులు', sizeSignIn: 'ప్రతి సైజ్‌ను మీపై చూడటానికి, సైన్ ఇన్ చేసి మీ కొలతలు సేవ్ చేయండి.', sizeScan: 'ప్రతి సైజ్‌ను మీపై చూడటానికి బాడీ స్కాన్ చేయండి.', sizeNoChart: 'ఈ ఉత్పత్తికి సైజ్ చార్ట్ లేదు, కాబట్టి సాధారణ ఫిట్‌లో చూపబడుతుంది.', sizeLoading: 'మీ కొలతలు చూస్తోంది…', inSize: '{name}, సైజ్ {size}', signIn: 'సైన్ ఇన్', doScan: 'బాడీ స్కాన్',
  },
  kn: {
    noProductPhoto: 'ಈ ಉತ್ಪನ್ನಕ್ಕೆ ಟ್ರೈ ಮಾಡಲು ಇನ್ನೂ ಫೋಟೋ ಇಲ್ಲ.', noProduct: 'ಆ ಉತ್ಪನ್ನವನ್ನು ಲೋಡ್ ಮಾಡಲಾಗಲಿಲ್ಲ.', noPiecePhoto: 'ಆ ಉಡುಪಿಗೆ ಟ್ರೈ ಮಾಡಲು ಚಿತ್ರವಿಲ್ಲ.',
    signInWardrobe: 'ನಿಮ್ಮ ವಾರ್ಡ್‌ರೋಬ್ ಉಡುಪುಗಳನ್ನು ಟ್ರೈ ಮಾಡಲು ಸೈನ್ ಇನ್ ಮಾಡಿ.', noDesign: 'ಆ ಡಿಸೈನ್ ಸಿಗಲಿಲ್ಲ, ಅಥವಾ ಅದನ್ನು ಪ್ರಕಟಿಸಿಲ್ಲ.', badLookLink: 'ಆ ಲುಕ್ ಲಿಂಕ್ ಪೂರ್ಣವಾಗಿಲ್ಲ.',
    noSavedLook: 'ಉಳಿಸಿದ ಆ ಲುಕ್ ಸಿಗಲಿಲ್ಲ.', signInLooks: 'ನೀವು ಉಳಿಸಿದ ಲುಕ್‌ಗಳನ್ನು ತೆರೆಯಲು ಸೈನ್ ಇನ್ ಮಾಡಿ.', lookName: '{name} ಲುಕ್', myLook: 'ನನ್ನ ಲುಕ್',
    lookSaved: 'ಲುಕ್ ಉಳಿಸಲಾಗಿದೆ. ಪೂರ್ಣ ಲುಕ್‌ನಲ್ಲಿ ನೋಡಿ.', lookNotSaved: 'ಲುಕ್ ಉಳಿಸಲಾಗಲಿಲ್ಲ.', badPhoto: 'ಆ ಫೋಟೋ ಓದಲಾಗಲಿಲ್ಲ. ಬೇರೆಯದನ್ನು ಪ್ರಯತ್ನಿಸಿ.',
    noFaceTracker: 'ಮುಖದ ಟ್ರ್ಯಾಕರ್ ಲೋಡ್ ಆಗಲಿಲ್ಲ.', noHandTracker: 'ಕೈ ಟ್ರ್ಯಾಕರ್ ಲೋಡ್ ಆಗಲಿಲ್ಲ.', noBodyTracker: 'ದೇಹದ ಟ್ರ್ಯಾಕರ್ ಲೋಡ್ ಆಗಲಿಲ್ಲ. ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಲು ಪುಟವನ್ನು ರೀಲೋಡ್ ಮಾಡಿ.',
    backAdded: 'ಹಿಂಭಾಗದ ಫೋಟೋ ಸೇರಿಸಲಾಗಿದೆ. ನೋಡಲು ಹಿಂದೆ ತಿರುಗಿ.', from: '{source} ಇಂದ', badLink: 'ಆ ಲಿಂಕ್ ತೆರೆಯಲಾಗಲಿಲ್ಲ.', photoSaved: 'ಫೋಟೋ ನಿಮ್ಮ ಸಾಧನದಲ್ಲಿ ಉಳಿಸಲಾಗಿದೆ',
    kicker: 'ಲೈವ್ ಟ್ರಯಲ್ ರೂಮ್', title1: 'ಉಡುಪಿನ ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.', title2: 'ನಿಮ್ಮ ಮೇಲೆ ನೋಡಿ.',
    device: 'ನಿಮ್ಮ ಕ್ಯಾಮೆರಾ ದೃಶ್ಯ ಈ ಸಾಧನದಿಂದ ಹೊರಗೆ ಹೋಗುವುದಿಲ್ಲ. ನೀವು ಅಪ್‌ಲೋಡ್ ಮಾಡುವ ಫೋಟೋಗಳು ಮತ್ತು ಉಡುಪಿನ ಫೋಟೋಗಳನ್ನು ಮೆಮೊರಿಯಲ್ಲಿ ಮಾತ್ರ ಬಳಸಲಾಗುತ್ತದೆ, ಸಂಗ್ರಹಿಸುವುದಿಲ್ಲ.',
    railLabel: 'ನಿಮ್ಮ ಉಡುಪುಗಳು ಮತ್ತು ಆಕ್ಸೆಸರಿಗಳು', tabsLabel: 'ಏನನ್ನು ಟ್ರೈ ಮಾಡಬೇಕು', 'tab.clothes': 'ಉಡುಪುಗಳು', 'tab.accessories': 'ಆಕ್ಸೆಸರಿಗಳು', 'tab.look': 'ಕೂದಲು & ಮೇಕಪ್',
    yourClothes: 'ನಿಮ್ಮ ಉಡುಪುಗಳು', cutting: 'ಕತ್ತರಿಸುತ್ತಿದೆ', upload: 'ಉಡುಪಿನ ಫೋಟೋ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ', uploadHint: 'ಒಂದು ವಸ್ತು, ಮುಂಭಾಗ, ಸರಳ ಹಿನ್ನೆಲೆ',
    pasteLink: 'ಅಥವಾ ಯಾವುದೇ ಅಂಗಡಿಯ ಉತ್ಪನ್ನ ಲಿಂಕ್ ಪೇಸ್ಟ್ ಮಾಡಿ', fetching: 'ತರುತ್ತಿದೆ', add: 'ಸೇರಿಸಿ', getLens: 'FitVerse Lens ಬ್ರೌಸರ್ ಎಕ್ಸ್‌ಟೆನ್ಷನ್ ಪಡೆಯಿರಿ', sample: 'ಅಥವಾ ಒಂದು ಮಾದರಿ ಟ್ರೈ ಮಾಡಿ',
    'sample.kurta': 'ಚೆಂಡು ಹೂವಿನ ಬಣ್ಣದ ಕುರ್ತಾ', 'sample.tee': 'ನೀಲಿ ಟಿ-ಶರ್ಟ್', 'sample.dress': 'ಪೋಲ್ಕಾ ಡಾಟ್ ಡ್ರೆಸ್', trySample: '{name} ಟ್ರೈ ಮಾಡಿ', youWearing: '{name} ಧರಿಸಿದ ನೀವು',
    cameraView: 'ಕ್ಯಾಮೆರಾ ದೃಶ್ಯ', ready: 'ಸಿದ್ಧ: {name}', pickFirst: 'ಒಂದು ಉಡುಪು ಆಯ್ಕೆಮಾಡಿ, ನಂತರ ಕ್ಯಾಮೆರಾ ಆನ್ ಮಾಡಿ', standBack: 'ನಿಮ್ಮ ಭುಜ ಮತ್ತು ಹಿಪ್ ಕಾಣುವಂತೆ ಹಿಂದೆ ನಿಲ್ಲಿ.',
    camOn: 'ಕ್ಯಾಮೆರಾ ಆನ್ ಮಾಡಿ', usePhoto: 'ಬದಲಿಗೆ ನನ್ನ ಫೋಟೋ ಬಳಸಿ', camDenied: 'ಕ್ಯಾಮೆರಾ ಅನುಮತಿ ಆಫ್ ಆಗಿದೆ. ಅಡ್ರೆಸ್ ಬಾರ್‌ನಲ್ಲಿ ಅನುಮತಿಸಿ, ಅಥವಾ ಫೋಟೋ ಬಳಸಿ.',
    storeBlocked: 'ಈ ಅಂಗಡಿ ಬೇರೆ ವೆಬ್‌ಸೈಟ್‌ಗಳಿಗೆ ತನ್ನ ಪುಟಗಳನ್ನು ತೆರೆಯಲು ಬಿಡುವುದಿಲ್ಲ.', copySteps: 'ಅಂಗಡಿಯ ಪುಟದಲ್ಲಿ ಉತ್ಪನ್ನದ ಫೋಟೋ ಮೇಲೆ ರೈಟ್-ಕ್ಲಿಕ್ ಮಾಡಿ "Copy image" ಆರಿಸಿ, ನಂತರ ಇಲ್ಲಿ Ctrl+V ಒತ್ತಿ. ಫೋನ್‌ನಲ್ಲಿ ಫೋಟೋ ಉಳಿಸಿ ಮೇಲೆ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ.',
    dropHint: 'ಫೋಟೋವನ್ನು ಪೇಸ್ಟ್ (Ctrl+V) ಮಾಡಬಹುದು ಅಥವಾ ಇಲ್ಲಿ ಎಳೆದು ಬಿಡಬಹುದು.', pasted: 'ಪೇಸ್ಟ್ ಮಾಡಿದ ಫೋಟೋ', camMissing: 'ನಿಮ್ಮ ಕಂಪ್ಯೂಟರ್‌ನಲ್ಲಿ ಈಗ ಯಾವುದೇ ಕ್ಯಾಮೆರಾ ಕಾಣುತ್ತಿಲ್ಲ. ಕ್ಯಾಮೆರಾ ಇದ್ದರೆ: ಕೀಬೋರ್ಡ್‌ನಲ್ಲಿ ಕ್ಯಾಮೆರಾ ಕೀ ಒತ್ತಿ (ಇದ್ದರೆ) ಅಥವಾ ಕವರ್ ತೆರೆಯಿರಿ, Windows Settings → Bluetooth & devices → Cameras ನೋಡಿ, ಅಥವಾ ಕಂಪ್ಯೂಟರ್ ರೀಸ್ಟಾರ್ಟ್ ಮಾಡಿ. ಕ್ಯಾಮೆರಾ ಕಂಡ ತಕ್ಷಣ ತಾನಾಗಿ ಆನ್ ಆಗುತ್ತದೆ, ಅಥವಾ ನಿಮ್ಮ ಫೋಟೋ ಬಳಸಿ.',
    camBusy: 'ಕ್ಯಾಮೆರಾ ಬೇರೆ ಆ್ಯಪ್‌ನಲ್ಲಿ ಬಳಕೆಯಲ್ಲಿದೆ ಅಥವಾ ಆಫ್ ಆಗಿದೆ. Zoom, Teams, Meet ಮುಚ್ಚಿ, ಅಥವಾ Windows Settings → Privacy → Camera ನಲ್ಲಿ ಅನುಮತಿ ಆನ್ ಮಾಡಿ, ನಂತರ ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ.', camRetry: 'ಕ್ಯಾಮೆರಾವನ್ನು ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ',
    lensWaiting: 'FitVerse Lens ನಿಂದ ನಿಮ್ಮ ಫೋಟೋ ತರುತ್ತಿದೆ…', lensMissing: 'FitVerse Lens ಫೋಟೋ ಕಳುಹಿಸಲಿಲ್ಲ. ಉತ್ಪನ್ನದ ಮೇಲೆ ಮತ್ತೆ ರೈಟ್-ಕ್ಲಿಕ್ ಮಾಡಿ.', shared: 'ಹಂಚಿದ ಫೋಟೋ',
    camNone: 'ಈ ಸಾಧನದಲ್ಲಿ ಕ್ಯಾಮೆರಾ ತೆರೆಯಲಾಗಲಿಲ್ಲ. ಬದಲಿಗೆ ಫೋಟೋ ಬಳಸಿ.', holdBefore: 'ಮೊದಲು ಹೇಗಿತ್ತು ನೋಡಲು ಒತ್ತಿ ಹಿಡಿಯಿರಿ', tracking: 'ನಿಮ್ಮನ್ನು ಟ್ರ್ಯಾಕ್ ಮಾಡುತ್ತಿದೆ',
    trackStarting: 'ದೇಹದ ಟ್ರ್ಯಾಕಿಂಗ್ ಶುರುವಾಗುತ್ತಿದೆ…', trackLost: 'ನಿಮ್ಮ ಭುಜ ಮತ್ತು ಹಿಪ್ ಕಾಣುವಂತೆ ಹಿಂದೆ ಸರಿಯಿರಿ', pickLeft: 'ಎಡಭಾಗದಲ್ಲಿ ಒಂದು ಉಡುಪು ಆಯ್ಕೆಮಾಡಿ',
    facing: 'ಕ್ಯಾಮೆರಾ ಕಡೆ ನೋಡುತ್ತಿದ್ದೀರಿ', backView: 'ಹಿಂಭಾಗದ ನೋಟ', turnedLeft: 'ನಿಮ್ಮ ಎಡಕ್ಕೆ {n}° ತಿರುಗಿದ್ದೀರಿ', turnedRight: 'ನಿಮ್ಮ ಬಲಕ್ಕೆ {n}° ತಿರುಗಿದ್ದೀರಿ', generating: 'ತಯಾರಾಗುತ್ತಿದೆ',
    queue: 'ಸರದಿಯಲ್ಲಿ: ನಿಮ್ಮ ಮುಂದೆ {n}', drawing: 'ಈ ಉಡುಪಿನಲ್ಲಿ ನಿಮ್ಮನ್ನು GPU ಮೇಲೆ ಚಿತ್ರಿಸುತ್ತಿದೆ…', aiProgress: 'ನೈಜ ಟ್ರೈ-ಆನ್ ಪ್ರಗತಿ',
    meanwhile: 'ಅಷ್ಟರಲ್ಲಿ ನೀವು ಉಡುಪುಗಳನ್ನು ಟ್ರೈ ಮಾಡುತ್ತಿರಬಹುದು.', aiAlt: '{name} ಧರಿಸಿದ ನಿಮ್ಮ ನೈಜ ಚಿತ್ರ', cloth: 'ಉಡುಪು',
    fit: 'ಫಿಟ್', snug: 'ಬಿಗಿ', loose: 'ಸಡಿಲ', regular: 'ಸಾಮಾನ್ಯ', length: 'ಉದ್ದ', sleeves: 'ತೋಳುಗಳು',
    'sleeve.auto': 'ಆಟೋ', 'sleeve.short': 'ಚಿಕ್ಕ', 'sleeve.long': 'ಉದ್ದ', 'sleeve.none': 'ಇಲ್ಲ',
    changeBack: 'ಹಿಂಭಾಗದ ಫೋಟೋ ಬದಲಿಸಿ', addBack: 'ಹಿಂಭಾಗದ ಫೋಟೋ ಸೇರಿಸಿ', backShown: 'ನೀವು ಹಿಂದೆ ತಿರುಗಿದಾಗ ಕಾಣುತ್ತದೆ.',
    backShownFabric: 'ನೀವು ಹಿಂದೆ ತಿರುಗಿದಾಗ ಕಾಣುತ್ತದೆ; ಅಲ್ಲಿಯವರೆಗೆ ಹಿಂಭಾಗಕ್ಕೆ ಉಡುಪಿನ ಬಟ್ಟೆಯನ್ನೇ ಬಳಸಲಾಗುತ್ತದೆ.',
    realism: 'ನೈಜತೆ', light: 'ಕೋಣೆಯ ನಿಜವಾದ ಬೆಳಕು', hands: 'ಕೈಗಳು ಮುಂದೆ', physics: 'ಬಟ್ಟೆಯ ಚಲನೆ', hideCloth: 'ಉಡುಪು ಮರೆಮಾಡಿ', showCloth: 'ಉಡುಪು ತೋರಿಸಿ',
    switchCam: 'ಕ್ಯಾಮೆರಾ ಬದಲಿಸಿ', closePhoto: 'ಫೋಟೋ ಮುಚ್ಚಿ', camOff: 'ಕ್ಯಾಮೆರಾ ಆಫ್ ಮಾಡಿ', aiType: 'ನೈಜ ಫೋಟೋಗಾಗಿ ಉಡುಪಿನ ಬಗೆ',
    viewSwitch: 'ನೈಜ ಚಿತ್ರ ಅಥವಾ ಲೈವ್ ನೋಟ', viewReal: 'ನೈಜ', viewLive: 'ಲೈವ್',
    aiTop: 'ಟಾಪ್ / ಶರ್ಟ್', aiDress: 'ಕುರ್ತಾ / ಡ್ರೆಸ್', aiPants: 'ಪ್ಯಾಂಟ್ / ಸ್ಕರ್ಟ್', quality: 'ಗುಣಮಟ್ಟ', fast: 'ವೇಗ', best: 'ಅತ್ಯುತ್ತಮ ಗುಣಮಟ್ಟ', auto: 'ನಾನು ಅಲುಗಾಡದೆ ನಿಂತಾಗ ಸ್ವಯಂಚಾಲಿತ',
    making: 'ನೈಜವಾಗಿಸುತ್ತಿದೆ…', makeReal: 'ನೈಜ ಫೋಟೋದಂತೆ ಮಾಡಿ (AI)', min1: 'ಸುಮಾರು 1 ನಿಮಿಷ.', min15: 'ಸುಮಾರು 1½ ನಿಮಿಷ.',
    bestIn: 'ಒಂದೇ ಮೈಗೆ ಹೊಂದುವ ಪದರದಲ್ಲಿ (ತೆರೆದ ಜಾಕೆಟ್ ಇಲ್ಲದೆ), ನೇರವಾಗಿ ನಿಂತರೆ ಉತ್ತಮ.', signInAi: 'AI ಮೂಲಕ ನೈಜ ಚಿತ್ರ ಮಾಡಲು ಸೈನ್ ಇನ್ ಮಾಡಿ.',
    wantFit: 'ಹೇಗೆ ಕಾಣುತ್ತದೆ ಎಂಬುದಷ್ಟೇ ಅಲ್ಲ, <b>ಹೊಂದುತ್ತದೆಯೇ</b> ಎಂದು ತಿಳಿಯಬೇಕೇ? ಬಾಡಿ ಸ್ಕ್ಯಾನ್ ಮೂಲಕ ನಿಮ್ಮ ಅಳತೆಗಳನ್ನು ಉಳಿಸಿ.', createProfile: 'ನಿಮ್ಮ ಫಿಟ್ ಪ್ರೊಫೈಲ್ ರಚಿಸಿ',
    sizeOnYou: 'ನಿಮ್ಮ ಮೇಲೆ ಸೈಜ್', sizeHow: 'ಪ್ರತಿ ಸೈಜ್ ಅದರ ನಿಜವಾದ ಅಳತೆಗಳಂತೆ ನಿಮ್ಮ ದೇಹದ ಮೇಲೆ ತೋರಿಸಲಾಗಿದೆ.', sizeBest: 'ನಿಮಗೆ ಉತ್ತಮ', fitMap: 'ಫಿಟ್ ಮ್ಯಾಪ್', compare: 'ಹೋಲಿಸಿ', compareWith: 'ಇದರೊಂದಿಗೆ ಹೋಲಿಸಿ', divider: 'ವಿಭಜಕ ರೇಖೆ', zoneSnug: 'ಬಿಗಿ', zoneIdeal: 'ಸರಿಯಾಗಿದೆ', zoneLoose: 'ಸಡಿಲ', sizeSignIn: 'ಪ್ರತಿ ಸೈಜ್ ಅನ್ನು ನಿಮ್ಮ ಮೇಲೆ ನೋಡಲು, ಸೈನ್ ಇನ್ ಮಾಡಿ ನಿಮ್ಮ ಅಳತೆಗಳನ್ನು ಉಳಿಸಿ.', sizeScan: 'ಪ್ರತಿ ಸೈಜ್ ಅನ್ನು ನಿಮ್ಮ ಮೇಲೆ ನೋಡಲು ಬಾಡಿ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ.', sizeNoChart: 'ಈ ಉತ್ಪನ್ನಕ್ಕೆ ಸೈಜ್ ಚಾರ್ಟ್ ಇಲ್ಲ, ಆದ್ದರಿಂದ ಸಾಮಾನ್ಯ ಫಿಟ್‌ನಲ್ಲಿ ತೋರಿಸಲಾಗಿದೆ.', sizeLoading: 'ನಿಮ್ಮ ಅಳತೆಗಳನ್ನು ನೋಡಲಾಗುತ್ತಿದೆ…', inSize: '{name}, ಸೈಜ್ {size}', signIn: 'ಸೈನ್ ಇನ್', doScan: 'ಬಾಡಿ ಸ್ಕ್ಯಾನ್',
  },
  ml: {
    noProductPhoto: 'ഈ ഉൽപ്പന്നത്തിന് ട്രൈ ചെയ്യാൻ ഇതുവരെ ഫോട്ടോ ഇല്ല.', noProduct: 'ആ ഉൽപ്പന്നം ലോഡ് ചെയ്യാനായില്ല.', noPiecePhoto: 'ആ വസ്ത്രത്തിന് ട്രൈ ചെയ്യാൻ ചിത്രമില്ല.',
    signInWardrobe: 'നിങ്ങളുടെ വാർഡ്രോബിലെ വസ്ത്രങ്ങൾ ട്രൈ ചെയ്യാൻ സൈൻ ഇൻ ചെയ്യുക.', noDesign: 'ആ ഡിസൈൻ കണ്ടെത്തിയില്ല, അല്ലെങ്കിൽ പ്രസിദ്ധീകരിച്ചിട്ടില്ല.', badLookLink: 'ആ ലുക്ക് ലിങ്ക് പൂർണ്ണമല്ല.',
    noSavedLook: 'സേവ് ചെയ്ത ആ ലുക്ക് കണ്ടെത്തിയില്ല.', signInLooks: 'സേവ് ചെയ്ത ലുക്കുകൾ തുറക്കാൻ സൈൻ ഇൻ ചെയ്യുക.', lookName: '{name} ലുക്ക്', myLook: 'എന്റെ ലുക്ക്',
    lookSaved: 'ലുക്ക് സേവ് ചെയ്തു. സമ്പൂർണ്ണ ലുക്കിൽ കാണാം.', lookNotSaved: 'ലുക്ക് സേവ് ചെയ്യാനായില്ല.', badPhoto: 'ആ ഫോട്ടോ വായിക്കാനായില്ല. മറ്റൊന്ന് ശ്രമിക്കുക.',
    noFaceTracker: 'മുഖ ട്രാക്കർ ലോഡ് ആയില്ല.', noHandTracker: 'കൈ ട്രാക്കർ ലോഡ് ആയില്ല.', noBodyTracker: 'ശരീര ട്രാക്കർ ലോഡ് ആയില്ല. വീണ്ടും ശ്രമിക്കാൻ പേജ് റീലോഡ് ചെയ്യുക.',
    backAdded: 'പിൻവശ ഫോട്ടോ ചേർത്തു. കാണാൻ തിരിഞ്ഞുനിൽക്കൂ.', from: '{source}-ൽ നിന്ന്', badLink: 'ആ ലിങ്ക് തുറക്കാനായില്ല.', photoSaved: 'ഫോട്ടോ നിങ്ങളുടെ ഉപകരണത്തിൽ സേവ് ചെയ്തു',
    kicker: 'ലൈവ് ട്രയൽ റൂം', title1: 'വസ്ത്രത്തിന്റെ ഫോട്ടോ അപ്‌ലോഡ് ചെയ്യൂ.', title2: 'നിങ്ങളുടെ മേൽ കാണൂ.',
    device: 'നിങ്ങളുടെ ക്യാമറ ദൃശ്യം ഈ ഉപകരണത്തിന് പുറത്തുപോകില്ല. നിങ്ങൾ അപ്‌ലോഡ് ചെയ്യുന്ന ഫോട്ടോകളും വസ്ത്ര ഫോട്ടോകളും മെമ്മറിയിൽ മാത്രം ഉപയോഗിക്കും, സൂക്ഷിക്കില്ല.',
    railLabel: 'നിങ്ങളുടെ വസ്ത്രങ്ങളും ആക്സസറികളും', tabsLabel: 'എന്ത് ട്രൈ ചെയ്യണം', 'tab.clothes': 'വസ്ത്രങ്ങൾ', 'tab.accessories': 'ആക്സസറികൾ', 'tab.look': 'മുടി & മേക്കപ്പ്',
    yourClothes: 'നിങ്ങളുടെ വസ്ത്രങ്ങൾ', cutting: 'മുറിച്ചെടുക്കുന്നു', upload: 'വസ്ത്രത്തിന്റെ ഫോട്ടോ അപ്‌ലോഡ് ചെയ്യുക', uploadHint: 'ഒരു വസ്ത്രം, മുൻവശം, ലളിതമായ പശ്ചാത്തലം',
    pasteLink: 'അല്ലെങ്കിൽ ഏത് കടയിൽ നിന്നുമുള്ള ഉൽപ്പന്ന ലിങ്ക് പേസ്റ്റ് ചെയ്യുക', fetching: 'കൊണ്ടുവരുന്നു', add: 'ചേർക്കുക', getLens: 'FitVerse Lens ബ്രൗസർ എക്സ്റ്റൻഷൻ നേടുക', sample: 'അല്ലെങ്കിൽ ഒരു സാമ്പിൾ ട്രൈ ചെയ്യുക',
    'sample.kurta': 'ജമന്തിനിറ കുർത്ത', 'sample.tee': 'നീല ടി-ഷർട്ട്', 'sample.dress': 'പോൾക്ക ഡോട്ട് ഡ്രസ്', trySample: '{name} ട്രൈ ചെയ്യുക', youWearing: '{name} ധരിച്ച നിങ്ങൾ',
    cameraView: 'ക്യാമറ ദൃശ്യം', ready: 'തയ്യാർ: {name}', pickFirst: 'ഒരു വസ്ത്രം തിരഞ്ഞെടുത്ത്, ക്യാമറ ഓണാക്കുക', standBack: 'തോളുകളും ഹിപ്പും കാണുംവിധം പിന്നോട്ട് നിൽക്കൂ.',
    camOn: 'ക്യാമറ ഓണാക്കുക', usePhoto: 'പകരം എന്റെ ഫോട്ടോ ഉപയോഗിക്കുക', camDenied: 'ക്യാമറ അനുമതി ഓഫാണ്. അഡ്രസ് ബാറിൽ അനുവദിക്കുക, അല്ലെങ്കിൽ ഫോട്ടോ ഉപയോഗിക്കുക.',
    storeBlocked: 'ഈ കട മറ്റ് വെബ്സൈറ്റുകളെ അതിന്റെ പേജുകൾ തുറക്കാൻ അനുവദിക്കുന്നില്ല.', copySteps: 'കടയുടെ പേജിൽ ഉൽപ്പന്നത്തിന്റെ ഫോട്ടോയിൽ റൈറ്റ്-ക്ലിക്ക് ചെയ്ത് "Copy image" തിരഞ്ഞെടുക്കുക, എന്നിട്ട് ഇവിടെ Ctrl+V അമർത്തുക. ഫോണിൽ ഫോട്ടോ സേവ് ചെയ്ത് മുകളിൽ അപ്‌ലോഡ് ചെയ്യുക.',
    dropHint: 'ഫോട്ടോ പേസ്റ്റ് (Ctrl+V) ചെയ്യാം, അല്ലെങ്കിൽ ഇവിടെ വലിച്ചിടാം.', pasted: 'പേസ്റ്റ് ചെയ്ത ഫോട്ടോ', camMissing: 'നിങ്ങളുടെ കമ്പ്യൂട്ടറിൽ ഇപ്പോൾ ഒരു ക്യാമറയും കാണുന്നില്ല. ക്യാമറ ഉണ്ടെങ്കിൽ: കീബോർഡിലെ ക്യാമറ കീ അമർത്തുക (ഉണ്ടെങ്കിൽ) അല്ലെങ്കിൽ കവർ തുറക്കുക, Windows Settings → Bluetooth & devices → Cameras നോക്കുക, അല്ലെങ്കിൽ കമ്പ്യൂട്ടർ റീസ്റ്റാർട്ട് ചെയ്യുക. ക്യാമറ കണ്ടാലുടൻ സ്വയം ഓണാകും, അല്ലെങ്കിൽ നിങ്ങളുടെ ഫോട്ടോ ഉപയോഗിക്കുക.',
    camBusy: 'ക്യാമറ മറ്റൊരു ആപ്പിൽ ഉപയോഗത്തിലാണ്, അല്ലെങ്കിൽ ഓഫാണ്. Zoom, Teams, Meet അടയ്ക്കുക, അല്ലെങ്കിൽ Windows Settings → Privacy → Camera-യിൽ അനുമതി ഓണാക്കുക, എന്നിട്ട് വീണ്ടും ശ്രമിക്കുക.', camRetry: 'ക്യാമറ വീണ്ടും ശ്രമിക്കുക',
    lensWaiting: 'FitVerse Lens-ൽ നിന്ന് നിങ്ങളുടെ ഫോട്ടോ കൊണ്ടുവരുന്നു…', lensMissing: 'FitVerse Lens ഫോട്ടോ അയച്ചില്ല. ഉൽപ്പന്നത്തിൽ വീണ്ടും റൈറ്റ്-ക്ലിക്ക് ചെയ്യുക.', shared: 'ഷെയർ ചെയ്ത ഫോട്ടോ',
    camNone: 'ഈ ഉപകരണത്തിൽ ക്യാമറ തുറക്കാനായില്ല. പകരം ഫോട്ടോ ഉപയോഗിക്കുക.', holdBefore: 'മുമ്പ് എങ്ങനെയായിരുന്നെന്ന് കാണാൻ അമർത്തിപ്പിടിക്കുക', tracking: 'നിങ്ങളെ ട്രാക്ക് ചെയ്യുന്നു',
    trackStarting: 'ശരീര ട്രാക്കിംഗ് തുടങ്ങുന്നു…', trackLost: 'തോളുകളും ഹിപ്പും കാണുംവിധം പിന്നോട്ട് മാറൂ', pickLeft: 'ഇടതുവശത്ത് ഒരു വസ്ത്രം തിരഞ്ഞെടുക്കുക',
    facing: 'ക്യാമറയിലേക്ക് നോക്കുന്നു', backView: 'പിൻവശ ദൃശ്യം', turnedLeft: 'ഇടത്തോട്ട് {n}° തിരിഞ്ഞു', turnedRight: 'വലത്തോട്ട് {n}° തിരിഞ്ഞു', generating: 'ഉണ്ടാക്കുന്നു',
    queue: 'ക്യൂവിൽ: നിങ്ങൾക്ക് മുന്നിൽ {n}', drawing: 'ഈ വസ്ത്രത്തിൽ നിങ്ങളെ GPU-വിൽ വരയ്ക്കുന്നു…', aiProgress: 'യഥാർത്ഥ രൂപ ട്രൈ-ഓൺ പുരോഗതി',
    meanwhile: 'അതിനിടയിൽ നിങ്ങൾക്ക് വസ്ത്രങ്ങൾ ട്രൈ ചെയ്തുകൊണ്ടിരിക്കാം.', aiAlt: '{name} ധരിച്ച നിങ്ങളുടെ യഥാർത്ഥ രൂപ ചിത്രം', cloth: 'വസ്ത്രം',
    fit: 'ഫിറ്റ്', snug: 'ഇറുക്കം', loose: 'അയവ്', regular: 'സാധാരണ', length: 'നീളം', sleeves: 'കൈകൾ',
    'sleeve.auto': 'ഓട്ടോ', 'sleeve.short': 'ചെറുത്', 'sleeve.long': 'നീളം', 'sleeve.none': 'ഇല്ല',
    changeBack: 'പിൻവശ ഫോട്ടോ മാറ്റുക', addBack: 'പിൻവശത്തിന്റെ ഫോട്ടോ ചേർക്കുക', backShown: 'നിങ്ങൾ തിരിയുമ്പോൾ കാണിക്കും.',
    backShownFabric: 'നിങ്ങൾ തിരിയുമ്പോൾ കാണിക്കും; അതുവരെ പിൻഭാഗത്തിന് വസ്ത്രത്തിന്റെ തന്നെ തുണി ഉപയോഗിക്കും.',
    realism: 'യാഥാർത്ഥ്യം', light: 'മുറിയിലെ യഥാർത്ഥ വെളിച്ചം', hands: 'കൈകൾ മുന്നിൽ', physics: 'തുണിയുടെ ചലനം', hideCloth: 'വസ്ത്രം മറയ്ക്കുക', showCloth: 'വസ്ത്രം കാണിക്കുക',
    switchCam: 'ക്യാമറ മാറ്റുക', closePhoto: 'ഫോട്ടോ അടയ്ക്കുക', camOff: 'ക്യാമറ ഓഫാക്കുക', aiType: 'യഥാർത്ഥ രൂപ ഫോട്ടോയ്ക്കുള്ള വസ്ത്ര തരം',
    viewSwitch: 'യഥാർത്ഥ ചിത്രമോ ലൈവ് കാഴ്ചയോ', viewReal: 'യഥാർത്ഥം', viewLive: 'ലൈവ്',
    aiTop: 'ടോപ്പ് / ഷർട്ട്', aiDress: 'കുർത്ത / ഡ്രസ്', aiPants: 'പാന്റ്സ് / സ്കർട്ട്', quality: 'ഗുണമേന്മ', fast: 'വേഗം', best: 'മികച്ച ഗുണമേന്മ', auto: 'ഞാൻ അനങ്ങാതെ നിൽക്കുമ്പോൾ ഓട്ടോമാറ്റിക്',
    making: 'യഥാർത്ഥമാക്കുന്നു…', makeReal: 'യഥാർത്ഥ ഫോട്ടോ പോലെയാക്കുക (AI)', min1: 'ഏകദേശം 1 മിനിറ്റ്.', min15: 'ഏകദേശം 1½ മിനിറ്റ്.',
    bestIn: 'ശരീരത്തോട് ചേർന്ന ഒരൊറ്റ പാളിയിൽ (തുറന്ന ജാക്കറ്റ് ഇല്ലാതെ), നിവർന്ന് നിന്നാൽ ഏറ്റവും നല്ലത്.', signInAi: 'AI ഉപയോഗിച്ച് യഥാർത്ഥ രൂപ ചിത്രം ഉണ്ടാക്കാൻ സൈൻ ഇൻ ചെയ്യുക.',
    wantFit: 'എങ്ങനെ കാണുന്നു എന്നു മാത്രമല്ല, <b>പാകമാകുമോ</b> എന്നറിയണോ? ബോഡി സ്കാൻ ഉപയോഗിച്ച് നിങ്ങളുടെ അളവുകൾ സേവ് ചെയ്യൂ.', createProfile: 'നിങ്ങളുടെ ഫിറ്റ് പ്രൊഫൈൽ ഉണ്ടാക്കുക',
    sizeOnYou: 'നിങ്ങളുടെ മേൽ സൈസ്', sizeHow: 'ഓരോ സൈസും അതിന്റെ യഥാർത്ഥ അളവുകളനുസരിച്ച് നിങ്ങളുടെ ശരീരത്തിൽ കാണിക്കുന്നു.', sizeBest: 'നിങ്ങൾക്ക് ഏറ്റവും നല്ലത്', fitMap: 'ഫിറ്റ് മാപ്പ്', compare: 'താരതമ്യം ചെയ്യുക', compareWith: 'ഇതുമായി താരതമ്യം ചെയ്യുക', divider: 'വിഭജന രേഖ', zoneSnug: 'ഇറുക്കം', zoneIdeal: 'കൃത്യം', zoneLoose: 'അയവ്', sizeSignIn: 'ഓരോ സൈസും നിങ്ങളുടെ മേൽ കാണാൻ, സൈൻ ഇൻ ചെയ്ത് നിങ്ങളുടെ അളവുകൾ സേവ് ചെയ്യൂ.', sizeScan: 'ഓരോ സൈസും നിങ്ങളുടെ മേൽ കാണാൻ ബോഡി സ്കാൻ ചെയ്യൂ.', sizeNoChart: 'ഈ ഉൽപ്പന്നത്തിന് സൈസ് ചാർട്ട് ഇല്ല, അതിനാൽ സാധാരണ ഫിറ്റിൽ കാണിക്കുന്നു.', sizeLoading: 'നിങ്ങളുടെ അളവുകൾ നോക്കുന്നു…', inSize: '{name}, സൈസ് {size}', signIn: 'സൈൻ ഇൻ', doScan: 'ബോഡി സ്കാൻ',
  },
})

type Item = {
  id: string; name: string; thumb: string; garment: Garment; category?: string; product?: { brand: string; sku: string; src: string; chart: GarmentSize[] }; hasBackPhoto?: boolean
}
/** Size-aware try-on for a product: every size's shape on this shopper, or why there isn't one. */
type Sizes = { item: string; state: 'loading' | 'ready' | 'signin' | 'scan' | 'nochart'; shapes?: SizeShape[]; fit?: FitResult; body?: BodyCm }

// category: what the AI photo is told the garment is (the API maps kurta and dress to a full-length
// garment). Without it a sample took the shopper's AI category, "Top / shirt" by default, and the
// AI photo cut the kurta off at the waist.
const SAMPLES = [
  { id: 'kurta', src: '/samples/kurta.svg', category: 'kurta' },
  { id: 'tee', src: '/samples/tee.svg', category: 'tshirt' },
  { id: 'dress', src: '/samples/dress.svg', category: 'dress' },
] as const

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image()
    img.onload = () => res(img)
    img.onerror = () => rej(new Error('image failed'))
    img.src = src
  })
}

/** Turn any image (an SVG sample too) into a JPEG on white, the way a phone photo arrives. */
async function toPhotoBlob(src: string): Promise<Blob> {
  const img = await loadImage(src)
  const c = document.createElement('canvas')
  c.width = img.naturalWidth || 800
  c.height = img.naturalHeight || 1000
  const ctx = c.getContext('2d')!
  ctx.fillStyle = '#f4f2ee'
  ctx.fillRect(0, 0, c.width, c.height)
  ctx.drawImage(img, 0, 0, c.width, c.height)
  return new Promise((res) => c.toBlob((b) => res(b!), 'image/jpeg', 0.92))
}

async function cutout(photo: Blob, name: string): Promise<Item> {
  const r = await api.garment(photo)
  const img = await loadImage(r.image)
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name,
    thumb: r.image,
    // a store picture of a model in a dress: tell the AI picture it's full length
    ...(r.kind === 'dress' ? { category: 'dress' } : {}),
    garment: { img, anchors: r.anchors, w: img.naturalWidth, h: img.naturalHeight },
  }
}

export default function TrialRoom() {
  const toast = useToast()
  const t = useT(W)
  const c = useCommon()
  // the drawing loop has its own t (time) and c (canvas): it reaches the words through this
  const wordsRef = useRef({ t, c })
  useEffect(() => { wordsRef.current = { t, c } })
  const { data: me } = useMe()
  const { videoRef, state: cam, reason: camWhy, facing, start, stop } = useCamera()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const compRef = useRef<Compositor | null>(null)
  const [items, setItems] = useState<Item[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [fit, setFit] = useState<Fit>({ ease: 1, length: 1, sleeves: 'auto' })
  // Realistic by default: a photo gets its AI picture by itself; the live camera only when ticked.
  const [autoAi, setAutoAi] = useState(true)
  const autoCam = useRef(false)
  const [aiView, setAiView] = useState<'real' | 'live'>('real')
  // AI pictures already made for this photo, by garment (cleared when the photo changes)
  const aiCache = useRef(new Map<string, string>())
  const photoKey = useRef(0)
  const features = useFeatures()
  const [show, setShow] = useState(true)
  const [tracking, setTracking] = useState<'none' | 'loading' | 'searching' | 'on'>('none')
  const [photoMode, setPhotoMode] = useState<HTMLImageElement | null>(null)

  const [look, setLook] = useState<Look>({ light: true, handsInFront: true, physics: true })
  const [turnDeg, setTurnDeg] = useState(0)
  const [tab, setTab] = useState<'clothes' | 'accessories' | 'look'>(() => {
    const t = new URLSearchParams(window.location.search).get('tab')
    return t === 'accessories' || t === 'look' ? t : 'clothes'
  })
  // Phase 6: Hair Colour and Makeup Mirror
  const [hair, setHair] = useState<HairSettings | null>(null)
  const [makeup, setMakeup] = useState<MakeupSettings>(NO_MAKEUP)
  const [styleProfile, setStyleProfile] = useState<StyleProfile | null>(null)
  const [suggestion, setSuggestion] = useState<LookSuggestion | null>(null)
  const [savingLook, setSavingLook] = useState(false)
  const lookLive = useRef({ hair: null as HairSettings | null, makeup: NO_MAKEUP, before: false })
  lookLive.current.hair = hair
  lookLive.current.makeup = makeup
  const [accs, setAccs] = useState<Accessory[]>([])
  const [wearing, setWearing] = useState<string[]>([])
  const [frameFit, setFrameFit] = useState<{ faceMm: number; size: string; frame: string } | null>(null)
  const accLive = useRef<Accessory[]>([])
  accLive.current = accs.filter((a) => wearing.includes(a.id))
  const [ai, setAi] = useState<{ forId?: string; busy: boolean; image?: string; error?: string; progress?: number; eta?: number; position?: number } | null>(null)
  const [quality, setQuality] = useState<'fast' | 'full'>('fast')
  const [link, setLink] = useState('')
  const [linkErr, setLinkErr] = useState('')
  const [linkBlocked, setLinkBlocked] = useState(false)
  const [dropping, setDropping] = useState(false)
  const [lensWait, setLensWait] = useState(false)
  const [aiCat, setAiCat] = useState('upper_body')
  const live = useRef({ fit, show, look, item: null as Item | null })
  // How long the shoulders have stayed put, for "Auto AI photo when I stand still".
  const still = useRef({ x: 0, y: 0, since: performance.now() })
  const lastAuto = useRef('')
  const engineUp = useRef<{ up: boolean; at: number } | null>(null)
  const selectedNow = useRef<string | null>(null) // the garment on screen right now, for async work
  useEffect(() => { selectedNow.current = selected }, [selected])
  // Size-aware try-on (Phase 26)
  const [sizes, setSizes] = useState<Sizes | null>(null)
  const [sizeSel, setSizeSel] = useState<string | null>(null)
  const [compareSel, setCompareSel] = useState<string | null>(null)
  const [fitMap, setFitMap] = useState(false)
  const [divider, setDivider] = useState(0.5)
  const shapeOf = (label: string | null) => (label && sizes?.state === 'ready' ? sizes.shapes!.find((x) => x.label === label) ?? null : null)
  const sizeLive = useRef({ shape: null as SizeShape | null, compare: null as SizeShape | null, body: {} as BodyCm, fitMap: false, divider: 0.5 })
  sizeLive.current = { shape: shapeOf(sizeSel), compare: compareSel && compareSel !== sizeSel ? shapeOf(compareSel) : null, body: sizes?.body ?? {}, fitMap, divider }
  live.current = { fit, show, look, item: items.find((i) => i.id === selected) ?? null }
  const aiCatNow = useRef(aiCat)
  aiCatNow.current = aiCat

  // Opened from a product page (?product=brand/sku): load that product's cut-out.
  const [params, setParams] = useSearchParams()
  const productParam = params.get('product')
  useEffect(() => {
    if (!productParam) return
    const [brand, sku] = productParam.split('/')
    const src = params.get('src') ?? 'link'
    let cancelled = false
    store.publicProduct(brand, decodeURIComponent(sku ?? ''), src).then(async ({ product }) => {
      if (cancelled || !product.image || !product.anchors) { if (!product.image) setError(t('noProductPhoto')); return }
      const img = await loadImage(product.image)
      const item: Item = { id: `product-${product.id}`, name: product.name, thumb: product.image, category: product.category, product: { brand, sku: product.sku, src, chart: product.sizes ?? [] },
        garment: { img, anchors: product.anchors, w: img.naturalWidth, h: img.naturalHeight } }
      setItems((xs) => (xs.some((x) => x.id === item.id) ? xs : [item, ...xs]))
      setSelected(item.id)
    }).catch(() => setError(t('noProduct')))
    return () => { cancelled = true }
  }, [productParam]) // eslint-disable-line react-hooks/exhaustive-deps

  // Opened from My Wardrobe (?wardrobe=<id>): try on your own piece.
  const wardrobeParam = params.get('wardrobe')
  useEffect(() => {
    if (!wardrobeParam) return
    let cancelled = false
    wardrobe.items().then(async ({ items: mine }) => {
      const w = mine.find((x) => String(x.id) === wardrobeParam)
      if (cancelled) return
      if (!w?.image || !w.anchors) { setError(t('noPiecePhoto')); return }
      const img = await loadImage(w.image)
      const item: Item = { id: `wardrobe-${w.id}`, name: w.name, thumb: w.image, category: w.category,
        garment: { img, anchors: w.anchors, w: img.naturalWidth, h: img.naturalHeight } }
      setItems((xs) => (xs.some((x) => x.id === item.id) ? xs : [item, ...xs]))
      setSelected(item.id)
    }).catch(() => setError(t('signInWardrobe')))
    return () => { cancelled = true }
  }, [wardrobeParam]) // eslint-disable-line react-hooks/exhaustive-deps

  // Phase 7: opened from the Design Studio or the Trend Board (?design=<id>): wear the design,
  // drawn to size M proportions with the same anchors a product photo would get.
  const designParam = params.get('design')
  useEffect(() => {
    if (!designParam) return
    let cancelled = false
    const id = Number(designParam)
    designs.get(id).catch(() => designs.trend(id)).then(({ design }) => {
      if (cancelled) return
      const front = renderDesign(design.params, { pxPerCm: 8 })
      const back = renderDesign(design.params, { pxPerCm: 8, view: 'back' })
      const b = document.createElement('canvas'); b.width = front.canvas.width; b.height = front.canvas.height
      b.getContext('2d')!.drawImage(back.canvas, 0, 0, b.width, b.height)
      const item: Item = { id: `design-${design.id}`, name: design.name, thumb: onWhite(front.canvas).toDataURL('image/jpeg', 0.92), category: design.template,
        garment: { img: front.canvas, anchors: front.anchors, w: front.canvas.width, h: front.canvas.height, back: b }, hasBackPhoto: true }
      setItems((xs) => (xs.some((x) => x.id === item.id) ? xs : [item, ...xs]))
      setSelected(item.id)
    }).catch(() => setError(t('noDesign')))
    return () => { cancelled = true }
  }, [designParam]) // eslint-disable-line react-hooks/exhaustive-deps

  // Phase 6: the style profile puts the shades that suit you first.
  useEffect(() => { if (me) looks.profile().then((r) => setStyleProfile(r.profile)).catch(() => {}) }, [me])

  /** Put on built-in sample accessories by id (from a suggested or saved look). */
  const wearSamples = useCallback(async (ids: string[]) => {
    const add: Accessory[] = []
    for (const id of ids) {
      const smp = ACC_SAMPLES.find((x) => x.id === id || `sample-${x.id}` === id)
      if (!smp) continue
      const img = await loadImg(smp.src)
      add.push({ id: `sample-${smp.id}`, name: smp.name, kind: smp.kind, thumb: smp.src, size: 1, hand: 'left', noseSide: 'left', parts: smp.parts.map((q) => ({ ...q, img })) })
    }
    if (!add.length) return
    setAccs((xs) => [...add.filter((a) => !xs.some((x) => x.id === a.id)), ...xs])
    setWearing((w) => [...new Set([...w, ...add.map((a) => a.id)])])
  }, [])

  // Opened with a look: ?look=<json> (a suggestion from Complete Look) or ?savedLook=<id>
  const lookParam = params.get('look'), savedParam = params.get('savedLook')
  useEffect(() => {
    if (lookParam) {
      try {
        const sg = JSON.parse(lookParam) as LookSuggestion
        setSuggestion(sg)
        setMakeup({ lipstick: sg.makeup.lipstick, finish: sg.makeup.lipstick.finish, kajal: sg.makeup.kajal, liner: sg.makeup.liner,
          shadow: sg.makeup.shadow, blush: sg.makeup.blush, bindi: sg.makeup.bindi ? { name: 'Red', hex: '#b3121f' } : null, intensity: 0.75 })
        wearSamples(sg.accessories ?? [])
      } catch { setError(t('badLookLink')) }
    }
    if (savedParam) {
      looks.saved().then(({ looks: mine }) => {
        const l = mine.find((x: SavedLook) => String(x.id) === savedParam)
        if (!l) { setError(t('noSavedLook')); return }
        if (l.makeup) setMakeup({ ...NO_MAKEUP, ...l.makeup })
        setHair(l.hair)
        wearSamples(l.accessories.map((a) => a.id))
      }).catch(() => setError(t('signInLooks')))
    }
  }, [lookParam, savedParam]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Save the complete look: what you're wearing, hair colour and makeup, with this picture. */
  async function saveLook() {
    const c = canvasRef.current
    if (!c || !me) return
    setSavingLook(true)
    try {
      const out = document.createElement('canvas')
      const k = Math.min(1, 1280 / Math.max(c.width, c.height))
      out.width = Math.round(c.width * k); out.height = Math.round(c.height * k)
      const x = out.getContext('2d')!
      if (!photoMode && facing === 'user') { x.translate(out.width, 0); x.scale(-1, 1) }
      x.drawImage(c, 0, 0, out.width, out.height)
      const cur = items.find((i) => i.id === selected)
      const itemIds = cur?.id.startsWith('wardrobe-') ? [Number(cur.id.slice(9))] : []
      const worn = accs.filter((a) => wearing.includes(a.id)).map((a) => ({ id: a.id, name: a.name.slice(0, 80), kind: a.kind }))
      const name = suggestion ? t('lookName', { name: suggestion.label }) : cur ? t('lookName', { name: cur.name }) : t('myLook')
      await looks.save({ name: name.slice(0, 60), occasion: suggestion?.occasion ?? null, itemIds, accessories: worn,
        hair, makeup: hasMakeup(makeup) ? makeup : null, photo: stageActive ? out.toDataURL('image/jpeg', 0.9) : undefined })
      toast(t('lookSaved'))
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('lookNotSaved'))
    } finally { setSavingLook(false) }
  }

  // Size-aware: a brand product with a size chart is drawn at a real size for this shopper. The
  // server's fit check gives every size's ease per zone; their saved measurements give the body.
  const curItem = items.find((i) => i.id === selected)
  const curProduct = curItem?.product
  const signedIn = !!me
  useEffect(() => {
    if (!curItem || !curProduct) { setSizes(null); return }
    if (!curProduct.chart.length) { setSizes({ item: curItem.id, state: 'nochart' }); return }
    if (!signedIn) { setSizes({ item: curItem.id, state: 'signin' }); return }
    let cancelled = false
    setSizes({ item: curItem.id, state: 'loading' })
    Promise.all([store.fit(curProduct.brand, curProduct.sku, curProduct.src), api.measurements()]).then(([fitRes, m]) => {
      if (cancelled) return
      const body = bodyOf(m.profile)
      const shapes = sizeShapes(body, fitRes, curProduct.chart)
      setSizes({ item: curItem.id, state: 'ready', shapes, fit: fitRes, body })
      const want = params.get('size')
      const first = want && shapes.some((x) => x.label === want) ? want : fitRes.recommended.size
      setSizeSel(first)
      setCompareSel(null)
    }).catch((e) => {
      if (cancelled) return
      const code = e instanceof ApiError ? e.code : ''
      setSizes({ item: curItem.id, state: code === 'no_measurements' ? 'scan' : e instanceof ApiError && e.status === 401 ? 'signin' : 'nochart' })
    })
    return () => { cancelled = true }
  }, [curItem?.id, signedIn]) // eslint-disable-line react-hooks/exhaustive-deps
  const sizeReady = sizes?.state === 'ready' && sizes.item === curItem?.id
  /** The divider follows the finger, measured on the picture itself (the canvas is letterboxed). */
  function dragDivider(e: React.PointerEvent<HTMLCanvasElement>) {
    const el = e.currentTarget, r = el.getBoundingClientRect()
    const contentW = Math.min(r.width, (r.height * el.width) / Math.max(1, el.height))
    const left = r.left + (r.width - contentW) / 2
    setDivider(Math.min(0.9, Math.max(0.1, (e.clientX - left) / contentW)))
  }
  const sizeResult = (label: string | null) => sizes?.fit?.sizes.find((x) => x.size === label) ?? null
  const otherSize = (label: string | null) => {
    const list = sizes?.shapes?.map((x) => x.label) ?? []
    const i = list.indexOf(label ?? '')
    return list[i + 1] ?? list[i - 1] ?? null
  }

  // Count a try-on for the brand once the shopper is actually being tracked wearing it.
  const counted = useRef(new Set<string>())
  const current0 = items.find((i) => i.id === selected)
  useEffect(() => {
    if (tracking === 'on' && current0?.product && !counted.current.has(current0.id)) {
      counted.current.add(current0.id)
      store.tried(current0.product.brand, current0.product.sku, current0.product.src).catch(() => {})
    }
  }, [tracking, current0])

  const addPhoto = useCallback(async (blob: Blob, name: string, key: string, category?: string) => {
    setBusy(key); setError('')
    try {
      const item = await cutout(blob, name)
      if (category) item.category = category
      setItems((xs) => [item, ...xs])
      setSelected(item.id)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('badPhoto'))
    } finally {
      setBusy(null)
    }
  }, [t])

  // Start loading body tracking and the body-outline model as soon as the Trial Room opens: the
  // outline model took ~3 s to arrive, and until then the cloth's width is only estimated.
  useEffect(() => { loadPose(tryOnPoseModel()).catch(() => {}); loadLiveSegmenter().catch(() => {}) }, [])

  // The render loop: camera (or a still photo) → body landmarks → cloth fitted, lit and
  // simulated (see lib/compositor.ts) → hands drawn back in front.
  useEffect(() => {
    const source = photoMode ?? (cam === 'live' ? videoRef.current : null)
    if (!source) { setTracking('none'); return }
    let raf = 0, alive = true
    const smooth = new Smoother(photoMode ? 1 : 0.6)
    const comp = new Compositor()
    compRef.current = comp
    const turnTracker = new FacingTracker()
    const thighs = new ThighTracker()
    const accR = new AccessoryRenderer()
    const makeupR = new MakeupRenderer()
    const hairC = new HairColourer()
    let base: HTMLCanvasElement | null = null
    let faceTask: FaceLandmarker | null = null, handTask: HandLandmarker | null = null
    let faceAsked = false, handAsked = false, lastFitShown = 0
    let armsAsked = false
    // Photo mode: ask the server once where the arms are (Arm outline), so a new top's body panel
    // stops covering an arm beside the body. Optional: on any failure the cloth draws as before.
    const armState = (v: 'asked' | 'ready' | 'none') => { (window as unknown as { __fvArms?: string }).__fvArms = v } // for tests
    const askArms = (img: HTMLImageElement, lm: { x: number; y: number; visibility?: number }[]) => {
      const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight))
      const cv = document.createElement('canvas')
      cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k)
      cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height)
      cv.toBlob((blob) => {
        if (!blob || !alive) { armsDone = true; armState('none'); return }
        api.arms(blob, lm.map((p) => [p.x, p.y, p.visibility ?? 1])).then((r) => {
          if (!alive) return
          if (!r.mask || !(r.arms.left.ok || r.arms.right.ok)) { armsDone = true; armState('none'); return }
          const m = new Image()
          m.onload = () => { if (alive) { comp.setArms(m); armsDone = true; armState(comp.hasArms() ? 'ready' : 'none') } }
          m.onerror = () => { armsDone = true; armState('none') }
          m.src = `data:image/png;base64,${r.mask}`
        }).catch(() => { armsDone = true; armState('none') })
      }, 'image/jpeg', 0.9)
    }
    // Old clothes away (photo mode): once the garment has settled (and the arm outline is in, as it
    // changes the cloth's shape), the photo and the cloth's shape go to the server, which clears
    // the shopper's own clothes peeking out around it and gives arms and neck skin back. The patch
    // is laid over the photo under the cloth. Optional: on any failure the photo stays as it is.
    let armsDone = false
    const cleaned = new Map<string, HTMLCanvasElement | null>() // per garment and size, for this photo
    let cleanAsked = '', cleanKey = '', cleanSince = 0
    // one at a time: each can take ~30 s on the engine's processor while the GPU makes an AI picture,
    // so flicking through sizes queued several and the engine turned them away as busy
    let cleanBusy = false
    const cleanState = (v: 'asked' | 'ready' | 'none', key: string) => { const g = window as unknown as { __fvClean?: string; __fvCleanFor?: string }; g.__fvClean = v; g.__fvCleanFor = key } // for tests
    const askClean = (img: HTMLImageElement, key: string, category: string, lm: { x: number; y: number; visibility?: number }[], tries = 0) => {
      const shape = comp.clothShape()
      if (!shape) { cleanState('none', key); return }
      const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight))
      const W = Math.round(img.naturalWidth * k), H = Math.round(img.naturalHeight * k)
      const pc = document.createElement('canvas'); pc.width = W; pc.height = H
      pc.getContext('2d')!.drawImage(img, 0, 0, W, H)
      const kc = document.createElement('canvas'); kc.width = W; kc.height = H
      kc.getContext('2d')!.drawImage(shape, 0, 0, W, H)
      const blob = (c: HTMLCanvasElement, type: string) => new Promise<Blob | null>((res) => c.toBlob(res, type, 0.9))
      cleanState('asked', key)
      cleanBusy = true
      Promise.all([blob(pc, 'image/jpeg'), blob(kc, 'image/png')]).then(([photo, keep]) => {
        if (!photo || !keep || !alive) throw new Error('no blob')
        return api.clean(photo, keep, category, lm.map((p) => [p.x, p.y, p.visibility ?? 1]))
      }).then((patch) => {
        if (!alive) return
        if (!patch) { cleaned.set(key, null); cleanState('none', key); return }
        const url = URL.createObjectURL(patch)
        const m = new Image()
        m.onload = () => {
          URL.revokeObjectURL(url)
          if (!alive) return
          const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight
          const x = c.getContext('2d')!
          x.drawImage(img, 0, 0)
          x.imageSmoothingQuality = 'high'
          x.drawImage(m, 0, 0, c.width, c.height)
          cleaned.set(key, c)
          cleanState('ready', key)
        }
        m.onerror = () => { URL.revokeObjectURL(url); cleanState('none', key) }
        m.src = url
      }).catch((e) => {
        // the engine busy for a moment: one more try a little later
        if (alive && cleanAsked === key && tries < 1 && e instanceof ApiError && e.code === 'clean_busy') setTimeout(() => { if (alive && cleanAsked === key) askClean(img, key, category, lm, tries + 1) }, 4000)
        else cleanState('none', key)
      }).finally(() => { cleanBusy = false })
    }
    let lastTurnShown = 0
    let morph: { from: SizeShape; to: SizeShape; start: number; item: string } | null = null
    let drawnShape: SizeShape | null = null
    let bCanvas: HTMLCanvasElement | null = null
    let segmenter: LiveSegmenter | null = null
    loadLiveSegmenter().then((s) => { segmenter = s }).catch(() => { /* hands-in-front is optional */ })
    setTracking('loading')
    loadPose(tryOnPoseModel()).then(async (pose) => {
      if (!alive) return
      // Fresh tracking for each photo or camera. In VIDEO mode the tracker starts from where the
      // last picture's body was, and a still photo is tracked once, so a second photo kept a body
      // placed from the first (shoulders 315–346 px off in testing). setOptions restarts it.
      await pose.setOptions({ runningMode: 'VIDEO' })
      if (!alive) return
      setTracking('searching')
      let lastFound = false, t = performance.now(), last = performance.now(), lastItem: Item | null = null
      let lastPose: ReturnType<typeof pose.detectForVideo> | null = null, poseSkip = 0
      let lastFace: ReturnType<FaceLandmarker['detectForVideo']> | null = null
      const loop = () => {
        if (!alive) return
        const c = canvasRef.current
        const w = photoMode ? photoMode.naturalWidth : (videoRef.current?.videoWidth ?? 0)
        const h = photoMode ? photoMode.naturalHeight : (videoRef.current?.videoHeight ?? 0)
        if (c && w && h) {
          if (c.width !== w || c.height !== h) { c.width = w; c.height = h }
          const ctx = c.getContext('2d')!
          ctx.setTransform(1, 0, 0, 1, 0, 0)
          // the photo with Old clothes away, while that garment (and size) is on
          const { item: itemNow, show: showNow } = live.current
          const keyNow = photoMode && itemNow && showNow && !sizeLive.current.compare ? `${itemNow.id}|${sizeLive.current.shape?.label ?? ''}` : ''
          const bg: CanvasImageSource = (keyNow && cleaned.get(keyNow)) || source
          ctx.drawImage(bg, 0, 0, w, h)
          ;(window as unknown as { __fvFrames?: number }).__fvFrames = ((window as unknown as { __fvFrames?: number }).__fvFrames ?? 0) + 1 // frame rate, for performance tests
          const now = performance.now()
          const dt = Math.min(0.05, (now - last) / 1000) || 1 / 60
          last = now
          t = Math.max(t + 1, now)
          const { item, fit: f, show: s, look: lkLook } = live.current
          const worn = accLive.current
          const lk = lookLive.current
          const lookOn = !lk.before && (!!lk.hair || hasMakeup(lk.makeup))
          // Body tracking every frame only when something hangs on the body (cloth, a necklace).
          // With just makeup or hair colour on, every 4th frame is enough (the tracking badge and
          // turn hints), which leaves the GPU to the face tracker: ~18 → ~25 fps on a laptop.
          const bodyEveryFrame = !lookOn || !!(item && s) || worn.some((x) => x.parts.some((q) => q.role === 'necklace'))
          // A still photo doesn't change: track it once (again only while nothing is found).
          const stillPhoto = !!photoMode && !!lastPose?.landmarks?.[0]
          if (!stillPhoto && (bodyEveryFrame || !lastPose || poseSkip++ % 4 === 0)) lastPose = pose.detectForVideo(source, t)
          const res = lastPose!
          const lm = res.landmarks?.[0]
          // after the cloth has been on for a moment (never in the first frames), and only with a
          // garment on: nothing to fit around the arms otherwise
          if (photoMode && lm && !armsAsked && item && s) {
            armsAsked = true; armState('asked')
            const img = photoMode, pts = lm
            setTimeout(() => { if (alive) askArms(img, pts) }, 1500)
          }
          if (keyNow !== cleanKey) { cleanKey = keyNow; cleanSince = now }
          if (photoMode && lm && keyNow && armsDone && !cleanBusy && cleanAsked !== keyNow && !cleaned.has(keyNow) && now - cleanSince > 1200 && item) {
            cleanAsked = keyNow
            askClean(photoMode, keyNow, item.category ?? aiCatNow.current, lm)
          }
          if (item !== lastItem) { comp.reset(); lastItem = item }
          const pts0 = lm ? smooth.push(lm, w, h, t) : null
          let faceFound = false
          // Trackers start only when something needs them: face (accessories on the face, makeup,
          // hair colour), hands (watch, ring, bangles). Fresh tracking for each photo or camera:
          // video mode would otherwise follow the face or hands from the previous picture, so
          // setOptions restarts the tracker.
          const needFace = lookOn || worn.some((x) => x.parts.some((q) => FACE_ROLES.includes(q.role)))
          const needHands = worn.some((x) => x.parts.some((q) => HAND_ROLES.includes(q.role)))
          if (needFace && !faceAsked) { faceAsked = true; loadFace().then(async (f) => { await f.setOptions({ runningMode: 'VIDEO' }); faceTask = f }).catch(() => setError(wordsRef.current.t('noFaceTracker'))) }
          if (needHands && !handAsked) { handAsked = true; loadHands().then(async (f) => { await f.setOptions({ runningMode: 'VIDEO' }); handTask = f }).catch(() => setError(wordsRef.current.t('noHandTracker'))) }
          let fr = needFace && faceTask && photoMode && lastFace?.faceLandmarks?.[0] ? lastFace : null
          if (!fr && needFace && faceTask) fr = lastFace = faceTask.detectForVideo(source, t)
          const face = fr?.faceLandmarks?.[0] ? faceOf(fr.faceLandmarks[0], w, h) : null
          // 1. Hair colour and makeup go on the camera frame itself, so everything drawn later
          //    (cloth, hands in front, jewellery, hair over earrings) is built on the made-up you.
          // The cloth's light, the body outline it hugs and the hands drawn back in front all come
          // from the photo itself, never the Old clothes away copy: read from the copy, the cleared
          // spots stopped counting as body, the cloth was trimmed to match, and more of the old
          // clothes showed (it took a dress's whole chest panel in testing).
          let frame: CanvasImageSource = source
          comp.anchor = face ? anchorOf(face) : null
          if (lookOn) {
            if (lk.hair && segmenter) {
              if (!photoMode || !comp.hairMask()) comp.segment(source, t, segmenter, w, h) // a still photo needs one mask
              const hm = comp.hairMask()
              if (hm) hairC.draw(ctx, hm, lk.hair, face, source) // hair goes first, onto the plain frame
            }
            if (face && hasMakeup(lk.makeup)) makeupR.draw(ctx, face, lk.makeup, source)
            base = base ?? document.createElement('canvas')
            if (base.width !== w || base.height !== h) { base.width = w; base.height = h }
            base.getContext('2d')!.drawImage(c, 0, 0)
            frame = base
            faceFound = !!face
          }
          if (lm) {
            const pts = pts0!
            const outline = { ...comp.bodyFit(pts, w, h), thigh: thighs.update(pts) }
            // Which way the person faces, so the cloth wraps around them as they turn.
            const fc = turnTracker.update(pts, res.worldLandmarks?.[0], outline, !!photoMode)
            if (now - lastTurnShown > 250) { lastTurnShown = now; setTurnDeg(Math.round((fc.yaw * 180) / Math.PI)) }
            if (item && s) {
              const turn = { yaw: fc.yaw, chest: fc.chest, hip: fc.hip, spanRatio: fc.spanRatio }
              const sz = sizeLive.current
              // Size-aware: ease into a newly chosen size over 300 ms instead of jumping
              let shape: SizeShape | null = null
              if (sz.shape) {
                if (!morph || morph.to.label !== sz.shape.label || morph.item !== item.id) {
                  morph = { from: morph && morph.item === item.id ? drawnShape ?? sz.shape : sz.shape, to: sz.shape, start: now, item: item.id }
                }
                const k = Math.min(1, (now - morph.start) / 300)
                shape = drawnShape = lerpShape(morph.from, morph.to, 1 - Math.pow(1 - k, 3))
              } else { morph = null; drawnShape = null }
              const fA: Fit = shape ? { ...f, size: shape, body: sz.body } : f
              const rig = buildRig(pts, item.garment, fA, 8, outline, turn)
              if (rig) comp.draw(ctx, frame, rig, item.garment, pts, lkLook, dt, segmenter, t, { fitMap: sz.fitMap && !!shape })
              // Two sizes side by side: the other size is drawn on a copy of the frame and shown on
              // the right of the divider (as the shopper sees it, so mirrored for a selfie camera).
              let rigB: ReturnType<typeof buildRig> = null
              if (shape && sz.compare) {
                rigB = buildRig(pts, item.garment, { ...f, size: sz.compare, body: sz.body }, 8, outline, turn)
                if (rigB) {
                  bCanvas = bCanvas ?? document.createElement('canvas')
                  if (bCanvas.width !== w || bCanvas.height !== h) { bCanvas.width = w; bCanvas.height = h }
                  const b = bCanvas.getContext('2d')!
                  b.setTransform(1, 0, 0, 1, 0, 0)
                  b.drawImage(frame, 0, 0, w, h)
                  comp.draw(b, frame, rigB, item.garment, pts, lkLook, dt, segmenter, t, { sim: comp.simB, segment: false, fitMap: sz.fitMap })
                  const mirror = !photoMode && facing === 'user'
                  const xd = (mirror ? 1 - sz.divider : sz.divider) * w
                  ctx.save()
                  ctx.beginPath()
                  if (mirror) ctx.rect(0, 0, xd, h); else ctx.rect(xd, 0, w - xd, h)
                  ctx.clip()
                  ctx.drawImage(bCanvas, 0, 0)
                  ctx.restore()
                  ctx.save()
                  ctx.fillStyle = 'rgba(255,255,255,0.95)'
                  ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 6
                  ctx.fillRect(xd - Math.max(1.5, w / 600), 0, Math.max(3, w / 300), h)
                  ctx.restore()
                }
              }
              // where the body and the cloth are, for alignment tests
              ;(window as unknown as { __fvAlign?: unknown }).__fvAlign = () => comp.alignStats(pts, w, h)
              ;(window as unknown as { __fvCloth?: unknown }).__fvCloth = () => comp.clothShape()?.toDataURL('image/png') ?? null
              ;(window as unknown as { __fvRig?: unknown }).__fvRig = rig ? { yaw: turn.yaw, lm: pts.map((p) => [Math.round(p.x), Math.round(p.y), +p.v.toFixed(2)]), outline, torso: rig.torso.dst, firstFreeRow: rig.firstFreeRow, src: rig.torso.src, g: { w: item.garment.w, h: item.garment.h, anchors: item.garment.anchors }, sleeves: rig.sleeves.map((sl) => ({ dst: sl.dst, front: !!sl.front })), w, h } : null
              ;(window as unknown as { __fvSize?: unknown }).__fvSize = rig?.size
                ? { label: sz.shape?.label, settled: !!morph && now - morph.start > 300, drawn: rig.size, compare: rigB?.size ? { label: sz.compare?.label, drawn: rigB.size } : null, w, h }
                : null
            }
          } else { smooth.reset(); comp.reset(); turnTracker.reset(); thighs.reset() }
          // 2. Accessories, then the hair drawn back over earrings and necklace ends.
          if (worn.length) {
            const hands = needHands && handTask ? handsOf(handTask.detectForVideo(source, t), w, h) : []
            accR.draw(ctx, worn, face, hands, pts0 ? [pts0[12], pts0[11]] : null, dt)
            faceFound = faceFound || !!face || hands.length > 0
            if (face && segmenter) { comp.segment(source, t, segmenter, w, h); comp.drawHair(ctx, frame, w, h) }
            if (now - lastFitShown > 600) { lastFitShown = now; setFrameFit(accR.frameFit()) }
          } else accR.reset()
          const found = !!lm || faceFound
          if (found !== lastFound) { lastFound = found; setTracking(found ? 'on' : 'searching') }
          if (lm) {
            const p = { x: (lm[11].x + lm[12].x) / 2, y: (lm[11].y + lm[12].y) / 2 }
            const st = still.current
            if (Math.hypot(p.x - st.x, p.y - st.y) > 0.012) { st.x = p.x; st.y = p.y; st.since = now } // moved
          } else still.current.since = now
        }
        raf = requestAnimationFrame(loop)
      }
      raf = requestAnimationFrame(loop)
    }).catch(() => setError(wordsRef.current.t('noBodyTracker')))
    return () => { alive = false; cancelAnimationFrame(raf) }
  }, [cam, photoMode, videoRef])

  /** Realistic Try-On: the current frame + the cloth go to Leffa on the GPU service. */
  async function makeRealistic() {
    const it = items.find((i) => i.id === selected)
    const source = photoMode ?? videoRef.current
    if (!it || !source) return
    const w = photoMode ? photoMode.naturalWidth : videoRef.current!.videoWidth
    const h = photoMode ? photoMode.naturalHeight : videoRef.current!.videoHeight
    const c = document.createElement('canvas')
    c.width = w; c.height = h
    c.getContext('2d')!.drawImage(source, 0, 0, w, h) // the plain frame, without the overlay
    const person = await new Promise<Blob>((res) => c.toBlob((b) => res(b!), 'image/jpeg', 0.92))
    const outline = compRef.current?.personMask() ?? null // this frame's body outline, for pasting back
    const garment = await (await fetch(it.thumb)).blob()
    const forId = it.id, key = `${photoMode ? photoKey.current : 'cam'}|${forId}`
    // the shopper moved on to another garment while the photos were prepared: don't spend the
    // GPU on one they left (it starts again if they come back)
    if (selectedNow.current !== forId) { if (lastAuto.current === key) lastAuto.current = ''; return }
    setAi({ forId, busy: true, progress: 0 })
    setAiView('real')
    try {
      const { id, position } = await tryon.start(person, garment, it.category ?? aiCat, quality)
      setAi({ forId, busy: true, progress: 0, position })
      // Poll for progress; the shopper can keep using the Trial Room meanwhile.
      for (;;) {
        await new Promise((r) => setTimeout(r, 1500))
        const st = await tryon.status(id)
        if (st.status === 'done') {
          // the engine paints small (576×768): keep the photo's own sharpness outside what it changed
          const image = st.image ? await pasteBack(c, st.image, outline, (img) => segmentStill(img, img.naturalWidth, img.naturalHeight)).catch(() => st.image) : st.image
          if (image && photoMode) aiCache.current.set(key, image)
          setAi({ forId, busy: false, image }); break
        }
        if (st.status === 'failed') { setAi({ forId, busy: false, error: st.error }); break }
        setAi({ forId, busy: true, progress: st.progress, eta: st.eta, position: st.position })
      }
    } catch (e) {
      setAi({ forId, busy: false, error: e instanceof ApiError ? e.message : wordsRef.current.c('error') })
    }
  }

  // The AI picture is pasted back with the segmenter's outline of it: have that model ready
  // while the engine works, instead of loading it (seconds on a phone) after the picture arrives.
  useEffect(() => {
    if (photoMode && tracking === 'on' && me && features.realisticTryOn) {
      const t = setTimeout(() => { void warmStillSegmenter() }, 300)
      return () => clearTimeout(t)
    }
  }, [photoMode, tracking, me, features.realisticTryOn])

  // Auto AI picture: a photo gets one by itself; the live camera after ~2 s standing still, if
  // ticked. Once per photo and garment; one at a time (the next waits for the GPU to be free).
  useEffect(() => {
    if (!autoAi || !me || !features.realisticTryOn || (!photoMode && !autoCam.current)) return
    const t = setInterval(() => {
      const it = items.find((i) => i.id === selected)
      const key = `${photoMode ? photoKey.current : 'cam'}|${it?.id}`
      if (!it || ai?.busy || tracking !== 'on' || lastAuto.current === key || aiCache.current.has(key)) return
      // a photo waits for its body outline, which the paste-back needs to keep the background as it was
      if (photoMode && !compRef.current?.personMask()) return
      if (performance.now() - still.current.since <= 2000) return
      lastAuto.current = key
      // only when the engine is up: off, the live view stays without an error (the button still
      // says why). Asked again after 30 s, so a picture starts once the engine is back.
      if (engineUp.current && performance.now() - engineUp.current.at < 30_000) {
        if (engineUp.current.up) makeRealistic(); else lastAuto.current = ''
        return
      }
      tryon.ready().then((r) => r.ready, () => false).then((up) => {
        engineUp.current = { up, at: performance.now() }
        if (up) makeRealistic(); else lastAuto.current = ''
      })
    }, 500)
    return () => clearInterval(t)
  }) // eslint-disable-line react-hooks/exhaustive-deps

  // A new photo: its own pictures.
  useEffect(() => { photoKey.current++; aiCache.current.clear(); if (!ai?.busy) setAi(null) }, [photoMode]) // eslint-disable-line react-hooks/exhaustive-deps
  // Back on a garment that already has its picture: show it again.
  useEffect(() => {
    if (ai?.busy || !selected) return
    const image = aiCache.current.get(`${photoKey.current}|${selected}`)
    if (image) setAi({ forId: selected, busy: false, image })
    else if (ai?.forId && ai.forId !== selected) setAi(null)
  }, [selected]) // eslint-disable-line react-hooks/exhaustive-deps

  /** The garment's back: cut out, then scaled onto the front's outline (see backTexture). */
  const addBack = useCallback(async (photo: Blob) => {
    const it = items.find((i) => i.id === selected)
    if (!it) return
    setBusy('back'); setError('')
    try {
      const r = await api.garment(photo)
      const img = await loadImage(r.image)
      const back = backTexture(it.garment, img)
      setItems((xs) => xs.map((x) => (x.id === it.id ? { ...x, garment: { ...x.garment, back }, hasBackPhoto: true } : x)))
      toast(t('backAdded'))
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('badPhoto'))
    } finally {
      setBusy(null)
    }
  }, [items, selected, toast, t])

  /** FitVerse Lens: a product page link or image link from any store. */
  const addLink = useCallback(async (url: string) => {
    setBusy('link'); setLinkErr(''); setLinkBlocked(false); setError('')
    try {
      const r = await tryon.lens(url)
      const img = await loadImage(r.image)
      const item: Item = { id: `lens-${Date.now()}`, name: r.title || t('from', { source: r.source }), thumb: r.image,
        ...(r.kind === 'dress' ? { category: 'dress' } : {}),
        garment: { img, anchors: r.anchors, w: img.naturalWidth, h: img.naturalHeight } }
      setItems((xs) => [item, ...xs])
      setSelected(item.id)
      setLink('')
    } catch (e) {
      // Stores like H&M refuse requests that don't come from a person's browser: explain the way round.
      if (e instanceof ApiError && e.code === 'store_blocked') { setLinkBlocked(true); setLinkErr(t('storeBlocked')) }
      else setLinkErr(e instanceof ApiError ? e.message : t('badLink'))
    } finally {
      setBusy(null)
    }
  }, [t])

  // Opened by the Lens browser extension: /trial-room?image=<url> (or ?link=<url>)
  const lensParam = params.get('image') ?? params.get('link')
  useEffect(() => { if (lensParam) addLink(lensParam) }, [lensParam]) // eslint-disable-line react-hooks/exhaustive-deps

  /** Forget a one-time address parameter (?lens=, ?shared=) once it has been used, so a reload doesn't repeat it. */
  const dropParam = useCallback((name: string) => {
    setParams((p) => { const n = new URLSearchParams(p); n.delete(name); return n }, { replace: true })
  }, [setParams])

  // Lens 1.1: the extension fetched the picture in the shopper's browser and hands it over here
  // (through its script on FitVerse pages). FitVerse's server never visits the store.
  const lensToken = params.get('lens')
  useEffect(() => {
    if (!lensToken) return
    let done = false
    setLensWait(true); setLinkErr(''); setLinkBlocked(false)
    const onMessage = async (e: MessageEvent) => {
      if (done || e.source !== window || e.origin !== location.origin) return
      const d = e.data as { type?: string; token?: string; dataUrl?: string; title?: string; source?: string; missing?: boolean }
      if (d?.type !== 'fitverse-lens-image' || d.token !== lensToken) return
      done = true
      setLensWait(false)
      dropParam('lens')
      if (d.missing || !d.dataUrl?.startsWith('data:image/')) { setLinkErr(t('lensMissing')); return }
      const blob = await (await fetch(d.dataUrl)).blob()
      addPhoto(blob, d.title || t('from', { source: d.source || 'Lens' }), 'upload')
    }
    window.addEventListener('message', onMessage)
    // ask until Lens answers (its script may load after this page), for up to 10 seconds
    const ask = () => window.postMessage({ type: 'fitverse-lens-ready', token: lensToken }, location.origin)
    ask()
    const tick = setInterval(ask, 300)
    const stop = setTimeout(() => { if (!done) { done = true; setLensWait(false); setLinkErr(t('lensMissing')); dropParam('lens') } }, 10_000)
    return () => { window.removeEventListener('message', onMessage); clearInterval(tick); clearTimeout(stop) }
  }, [lensToken]) // eslint-disable-line react-hooks/exhaustive-deps

  // Shared from another app to the installed FitVerse app (Share → FitVerse): the service worker keeps
  // the picture on this device for a moment and opens /trial-room?shared=1
  const shared = params.get('shared')
  useEffect(() => {
    if (shared !== '1' || !('caches' in window)) return
    ;(async () => {
      const cache = await caches.open('fitverse-share')
      const r = await cache.match('/shared-image')
      await cache.delete('/shared-image')
      dropParam('shared')
      if (r) addPhoto(await r.blob(), t('shared'), 'upload')
    })().catch(() => {})
  }, [shared]) // eslint-disable-line react-hooks/exhaustive-deps

  // A picture copied from any store page (right-click → Copy image) and pasted anywhere on the page
  // becomes a cloth. Works for stores that refuse links, because the picture comes from the shopper's own browser.
  useEffect(() => {
    if (tab !== 'clothes') return
    const onPaste = (e: ClipboardEvent) => {
      const file = Array.from(e.clipboardData?.files ?? []).find((f) => f.type.startsWith('image/'))
      if (!file) return                                    // text pastes (the link box) work as usual
      e.preventDefault()
      setLinkErr(''); setLinkBlocked(false)
      addPhoto(file, t('pasted'), 'upload')
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [tab, addPhoto, t])

  /** A picture dropped on the upload box: a file, or a picture dragged from another tab (its address). */
  function onDrop(e: React.DragEvent) {
    e.preventDefault()
    setDropping(false)
    const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/'))
    if (file) { addPhoto(file, file.name.replace(/\.[^.]+$/, '') || t('pasted'), 'upload'); return }
    const url = (e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain')).split('\n')[0].trim()
    if (/^https?:\/\//.test(url)) addLink(url)
  }

  function snapshot() {
    const c = canvasRef.current
    if (!c) return
    const out = document.createElement('canvas')
    out.width = c.width; out.height = c.height
    const ctx = out.getContext('2d')!
    if (!photoMode && facing === 'user') { ctx.translate(out.width, 0); ctx.scale(-1, 1) }
    ctx.drawImage(c, 0, 0)
    const a = document.createElement('a')
    a.download = `fitverse-trial-${Date.now()}.png`
    a.href = out.toDataURL('image/png')
    a.click()
    toast(t('photoSaved'))
  }

  const current = items.find((i) => i.id === selected)
  // the AI picture for the garment on show (never another garment's)
  const shownAi = ai && !ai.busy && ai.image && ai.forId === selected ? ai.image : undefined
  const mirrored = !photoMode && facing === 'user'
  const stageActive = cam === 'live' || !!photoMode

  return (
    <section className="hero-glow min-h-[100svh] pb-12 pt-[96px] text-ivory">
      <div className="wrap">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-marigold">{t('kicker')}</p>
            <h1 className={cn('mt-1 leading-[1.02]', t.lang === 'en' ? 'text-[clamp(2.2rem,4.4vw,3.6rem)]' : 'text-[clamp(1.9rem,3.8vw,3rem)]')}>{t('title1')} <em className="font-light italic text-marigold">{t('title2')}</em></h1>
          </div>
          <p className="max-w-sm text-ivory/65">{t('device')}</p>
        </div>

        <div className="mt-8 grid gap-6 lg:grid-cols-[300px_1fr]">
          {/* Clothes rail */}
          <aside className="order-2 lg:order-1" aria-label={t('railLabel')}>
            <div className="flex rounded-2xl bg-ivory/8 p-1" role="tablist" aria-label={t('tabsLabel')}>
              {(['clothes', 'accessories', 'look'] as const).map((k) => (
                <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                  className={cn('relative min-h-11 flex-1 rounded-xl px-1 text-[13px] font-bold', tab === k ? 'text-ink' : 'text-ivory/70 hover:text-ivory')}>
                  {tab === k && <motion.span layoutId="tr-tab" className="absolute inset-0 rounded-xl bg-marigold" transition={{ type: 'spring', stiffness: 400, damping: 32 }} />}
                  <span className="relative">{t(`tab.${k}`)}{k === 'accessories' && wearing.length ? ` · ${wearing.length}` : ''}</span>
                </button>
              ))}
            </div>
            {tab === 'look' ? <LookPanel hair={hair} setHair={setHair} makeup={makeup} setMakeup={setMakeup} profile={styleProfile} suggestion={suggestion}
              onBefore={(on) => { lookLive.current.before = on }} onSave={saveLook} canSave={!!me && stageActive} saving={savingLook} />
            : tab === 'accessories' ? <AccessoryPanel accs={accs} setAccs={setAccs} wearing={wearing} setWearing={setWearing} fit={frameFit} /> : <>
            <p className="mt-4 text-sm font-bold uppercase tracking-[0.14em] text-ivory/50">{t('yourClothes')}</p>
            <label onDragOver={(e) => { e.preventDefault(); setDropping(true) }} onDragLeave={() => setDropping(false)} onDrop={onDrop} data-testid="garment-drop"
              className={cn('group mt-3 flex min-h-24 cursor-pointer items-center gap-4 rounded-3xl border-2 border-dashed border-ivory/20 p-4 transition-colors hover:border-marigold hover:bg-ivory/5', dropping && 'border-marigold bg-marigold/10', busy === 'upload' && 'pointer-events-none opacity-70')}>
              <span className="grid size-14 shrink-0 place-items-center rounded-2xl bg-marigold text-ink transition-transform group-hover:rotate-[-6deg] group-hover:scale-105">
                {busy === 'upload' ? <RingsLoader label={t('cutting')} /> : <Plus className="size-6" aria-hidden />}
              </span>
              <span><span className="block font-bold">{t('upload')}</span><span className="text-sm text-ivory/55">{t('uploadHint')}</span>
                <span className="mt-1 hidden text-xs text-ivory/45 sm:block">{t('dropHint')}</span></span>
              <input type="file" accept="image/*" className="sr-only" data-testid="garment-input"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) addPhoto(f, f.name.replace(/\.[^.]+$/, ''), 'upload'); e.target.value = '' }} />
            </label>

            <form onSubmit={(e) => { e.preventDefault(); if (link.trim()) addLink(link.trim()) }} className="mt-3" aria-label="FitVerse Lens">
              <label htmlFor="lens-link" className="text-xs font-bold uppercase tracking-[0.14em] text-ivory/50">{t('pasteLink')}</label>
              <div className="mt-1.5 flex gap-2">
                <input id="lens-link" type="url" inputMode="url" placeholder="https://…" value={link} onChange={(e) => { setLink(e.target.value); setLinkErr('') }}
                  className="min-h-12 min-w-0 flex-1 rounded-2xl border-2 border-ivory/15 bg-ivory/5 px-4 text-ivory outline-none placeholder:text-ivory/35 focus:border-marigold" />
                <button type="submit" disabled={busy === 'link'} className="min-h-12 rounded-2xl bg-ivory px-4 font-bold text-ink disabled:opacity-60">{busy === 'link' ? <RingsLoader label={t('fetching')} /> : t('add')}</button>
              </div>
              {lensWait && <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-ivory/80" role="status" data-testid="lens-wait"><RingsLoader label={t('lensWaiting')} />{t('lensWaiting')}</p>}
              {linkErr && (
                <div className={cn('mt-2', linkBlocked && 'rounded-2xl bg-marigold/12 p-3 ring-1 ring-marigold/40')} role="alert" data-testid="link-error">
                  <p className="text-sm font-semibold text-marigold">{linkErr}</p>
                  {linkBlocked && <p className="mt-1 text-sm text-ivory/80" data-testid="copy-steps">{t('copySteps')}</p>}
                </div>
              )}
              {!linkBlocked && <a href="/lens" className="mt-1.5 inline-block text-xs font-bold text-ivory/60 underline underline-offset-2 hover:text-ivory">{t('getLens')}</a>}
            </form>

            <div className="mt-4 grid grid-cols-3 gap-3 lg:grid-cols-2">
              {items.map((it) => (
                <motion.button layout key={it.id} onClick={() => setSelected(it.id)} aria-pressed={it.id === selected}
                  className={cn('relative aspect-square overflow-hidden rounded-2xl bg-ivory/8 p-2 ring-2 transition-all hover:-translate-y-0.5', it.id === selected ? 'ring-marigold' : 'ring-transparent')}>
                  <img src={it.thumb} alt={it.name} className="size-full object-contain" />
                  {it.id === selected && <span className="absolute right-1.5 top-1.5 size-3 rounded-full bg-marigold ring-2 ring-ink" />}
                </motion.button>
              ))}
            </div>

            <p className="mt-6 text-sm font-bold uppercase tracking-[0.14em] text-ivory/50">{t('sample')}</p>
            <div className="mt-3 grid grid-cols-3 gap-3">
              {SAMPLES.map((s) => (
                <button key={s.id} disabled={!!busy} onClick={async () => addPhoto(await toPhotoBlob(s.src), t(`sample.${s.id}`), s.id, s.category)}
                  className="group relative aspect-square overflow-hidden rounded-2xl bg-ivory p-2 transition-transform hover:-translate-y-1 disabled:opacity-60" aria-label={t('trySample', { name: t(`sample.${s.id}`) })}>
                  <img src={s.src} alt="" className="size-full object-contain transition-transform duration-300 group-hover:scale-105" />
                  {busy === s.id && <span className="absolute inset-0 grid place-items-center bg-ink/60 text-marigold"><RingsLoader label={t('cutting')} /></span>}
                </button>
              ))}
            </div>
            </>}
            {error && <p role="alert" className="mt-4 rounded-2xl bg-kumkum/20 p-4 text-sm font-semibold">{error}</p>}
          </aside>

          {/* Stage */}
          <div className="order-1 lg:order-2">
            <div className="relative mx-auto aspect-[3/4] max-h-[74svh] w-full overflow-hidden rounded-[32px] bg-ink-2 ring-1 ring-ivory/10 sm:aspect-[4/3]" data-testid="stage">
              <video ref={videoRef} playsInline muted className="hidden" />
              <canvas ref={canvasRef} className={cn('absolute inset-0 size-full object-contain', mirrored && '-scale-x-100', compareSel && sizeReady && 'cursor-ew-resize touch-none')}
                onPointerDown={(e) => { if (compareSel && sizeReady) { e.currentTarget.setPointerCapture(e.pointerId); dragDivider(e) } }}
                onPointerMove={(e) => { if (compareSel && sizeReady && e.currentTarget.hasPointerCapture(e.pointerId)) dragDivider(e) }} aria-label={current ? t('youWearing', { name: sizeReady && sizeSel ? t('inSize', { name: current.name, size: sizeSel }) : current.name }) : t('cameraView')} role="img" />
              <AnimatePresence>
                {stageActive && shownAi && aiView === 'real' && (
                  <motion.img key={shownAi} src={shownAi} initial={{ opacity: 0, scale: 1.02 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
                    transition={{ duration: 0.45, ease: 'easeOut' }} data-testid="stage-ai"
                    alt={t('aiAlt', { name: current?.name ?? t('cloth') })} className={cn('absolute inset-0 size-full object-contain', !photoMode && mirrored && '-scale-x-100')} />
                )}
              </AnimatePresence>
              {stageActive && shownAi && (
                <div role="radiogroup" aria-label={t('viewSwitch')} className="absolute bottom-4 left-1/2 z-10 inline-flex -translate-x-1/2 rounded-full bg-ink/75 p-1 shadow-[0_10px_24px_-10px_rgb(0_0_0/.7)] ring-1 ring-ivory/20 backdrop-blur">
                  {([['real', t('viewReal')], ['live', t('viewLive')]] as const).map(([v, l]) => (
                    <button key={v} type="button" role="radio" aria-checked={aiView === v} onClick={() => setAiView(v)}
                      className={cn('min-h-10 rounded-full px-4 text-sm font-bold transition-all active:scale-95', aiView === v ? 'bg-marigold text-ink shadow-[0_4px_0_#b8780c]' : 'text-ivory/75 hover:text-ivory')}>{l}</button>
                  ))}
                </div>
              )}
              {stageActive && ai?.busy && ai.forId === selected && (
                <div className="absolute bottom-4 right-4 z-10 inline-flex items-center gap-2 rounded-full bg-ink/75 px-3 py-2 text-xs font-bold backdrop-blur" data-testid="stage-ai-busy">
                  <Sparkles className="size-4 text-marigold" aria-hidden /> {t('making')} {Math.round((ai.progress ?? 0) * 100)}%
                </div>
              )}
              {stageActive && sizeReady && sizeSel && (
                <div className="pointer-events-none absolute inset-x-3 top-3 flex justify-between" data-testid="stage-sizes">
                  <span className="rounded-full bg-ink/75 px-3 py-1 font-display text-sm font-bold text-ivory ring-2 ring-marigold backdrop-blur">{sizeSel}</span>
                  {compareSel && <span className="rounded-full bg-ink/75 px-3 py-1 font-display text-sm font-bold text-ivory ring-2 ring-[#4c8dff] backdrop-blur">{compareSel}</span>}
                </div>
              )}

              <AnimatePresence>
                {!stageActive && (
                  <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 grid place-items-center p-6 text-center">
                    <div className="max-w-sm">
                      <div className="mx-auto grid size-20 place-items-center rounded-full bg-marigold/15 text-marigold"><Camera className="size-9" aria-hidden /></div>
                      <h2 className="mt-5 text-3xl">{current ? t('ready', { name: current.name }) : t('pickFirst')}</h2>
                      <p className="mt-2 text-ivory/65">{t('standBack')}</p>
                      <div className="mt-6 flex flex-col items-center gap-3">
                        <button onClick={() => start('user')} className="inline-flex min-h-14 items-center gap-2 rounded-full bg-marigold px-8 font-bold text-ink shadow-[0_10px_40px_-10px_rgb(240_168_48/.7)] transition-transform hover:-translate-y-0.5 active:scale-95">
                          <Camera className="size-5" aria-hidden /> {t('camOn')}
                        </button>
                        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-bold text-ivory/80 underline decoration-marigold decoration-2 underline-offset-4 hover:text-ivory">
                          <ImageUp className="size-4" aria-hidden /> {t('usePhoto')}
                          <input type="file" accept="image/*" className="sr-only" data-testid="person-input"
                            onChange={async (e) => { const f = e.target.files?.[0]; if (f) setPhotoMode(await loadImage(URL.createObjectURL(f))); e.target.value = '' }} />
                        </label>
                        {(cam === 'denied' || cam === 'unavailable') && (
                          <div className="grid justify-items-center gap-2" role="alert" data-testid="camera-problem" data-reason={camWhy ?? ''}>
                            <p className="text-sm text-kumkum">{cam === 'denied' ? t('camDenied') : camWhy === 'missing' ? t('camMissing') : camWhy === 'busy' ? t('camBusy') : t('camNone')}</p>
                            {cam === 'unavailable' && (
                              <button type="button" onClick={() => start('user')} className="min-h-10 rounded-full px-4 text-sm font-bold text-ivory/80 ring-1 ring-ivory/25 hover:bg-ivory/10">{t('camRetry')}</button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* phones: the Hair & makeup panel is below the photo, so "hold for before" lives on the photo too */}
              {stageActive && tab === 'look' && (
                <button type="button" data-testid="before-after-stage"
                  onPointerDown={(e) => { (e.currentTarget as Element).setPointerCapture?.(e.pointerId); lookLive.current.before = true }}
                  onPointerUp={() => { lookLive.current.before = false }} onPointerCancel={() => { lookLive.current.before = false }}
                  onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') lookLive.current.before = true }} onKeyUp={() => { lookLive.current.before = false }}
                  onContextMenu={(e) => e.preventDefault()}
                  className="absolute bottom-4 right-4 z-10 inline-flex min-h-12 touch-none select-none items-center gap-2 rounded-full bg-ink/75 px-4 text-sm font-bold shadow-[0_8px_20px_-8px_rgb(0_0_0/.6)] ring-1 ring-ivory/20 backdrop-blur transition-transform active:scale-95 active:bg-marigold active:text-ink lg:hidden">
                  <Eye className="size-4" aria-hidden /> {t('holdBefore')}
                </button>
              )}
              {stageActive && (
                <div className="absolute left-4 top-4 flex flex-wrap gap-2" aria-live="polite">
                  <span className={cn('inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-bold backdrop-blur', tracking === 'on' ? 'bg-ideal/85' : 'bg-ink/70')} data-testid="tracking">
                    <span className={cn('size-2 rounded-full', tracking === 'on' ? 'bg-white' : 'animate-pulse bg-marigold')} />
                    {tracking === 'on' ? t('tracking') : tracking === 'loading' ? t('trackStarting') : t('trackLost')}
                  </span>
                  {!current && <span className="rounded-full bg-ink/70 px-3 py-1.5 text-xs font-bold backdrop-blur">{t('pickLeft')}</span>}
                  {tracking === 'on' && (
                    <span className="inline-flex items-center gap-2 rounded-full bg-ink/70 px-3 py-1.5 text-xs font-bold backdrop-blur" data-testid="turn">
                      <svg viewBox="-12 -12 24 24" className="size-4" aria-hidden>
                        <circle r="10" fill="none" stroke="currentColor" strokeOpacity=".35" strokeWidth="2" />
                        <line x1="0" y1="0" x2={Math.sin((turnDeg * Math.PI) / 180) * 9 * (mirrored ? -1 : 1)} y2={Math.cos((turnDeg * Math.PI) / 180) * 9} stroke="#F0A830" strokeWidth="3" strokeLinecap="round" />
                      </svg>
                      {Math.abs(turnDeg) < 20 ? t('facing') : Math.abs(turnDeg) > 150 ? t('backView') : t(turnDeg > 0 ? 'turnedLeft' : 'turnedRight', { n: Math.abs(turnDeg) })}
                    </span>
                  )}
                </div>
              )}
            </div>

            <AnimatePresence>
              {ai && (ai.busy || ai.image || ai.error) && (ai.busy || ai.forId === undefined || ai.forId === selected) && (
                <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-4 rounded-3xl bg-ivory/5 p-4 ring-1 ring-ivory/10" data-testid="realistic">
                  {ai.busy ? (
                    <div>
                      <p className="flex items-center gap-3 font-bold"><RingsLoader label={t('generating')} />
                        {ai.position && ai.position > 1 ? t('queue', { n: ai.position - 1 }) : t('drawing')}
                        {ai.eta ? <span className="font-normal text-ivory/60"> · about {ai.eta > 90 ? `${Math.round(ai.eta / 60)} min` : `${ai.eta} s`} left</span> : null}
                      </p>
                      <div className="mt-3 h-2 overflow-hidden rounded-full bg-ivory/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((ai.progress ?? 0) * 100)} aria-label={t('aiProgress')}>
                        <motion.div className="h-full rounded-full bg-gradient-to-r from-kumkum to-marigold" initial={false} animate={{ width: `${Math.max(4, (ai.progress ?? 0) * 100)}%` }} transition={{ ease: 'easeOut' }} />
                      </div>
                      <p className="mt-2 text-sm text-ivory/55">{t('meanwhile')}</p>
                    </div>
                  ) : ai.error ? (
                    <p role="alert" className="font-semibold text-marigold">{ai.error}</p>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="flex items-center gap-2 font-bold"><Sparkles className="size-4 text-marigold" aria-hidden /> {t('aiAlt', { name: current?.name ?? t('cloth') })}</p>
                      <div className="flex flex-wrap gap-2">
                        <a href={ai.image} download={`fitverse-realistic-${Date.now()}.jpg`} className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-marigold px-5 font-bold text-ink"><Download className="size-4" aria-hidden /> {c('save')}</a>
                        <button onClick={() => setAi(null)} className="min-h-11 rounded-2xl bg-ivory/10 px-4 font-bold">{c('close')}</button>
                      </div>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {/* Controls */}
            {stageActive && (
              <div className="mt-4 grid gap-4 rounded-3xl bg-ivory/5 p-4 ring-1 ring-ivory/10 md:grid-cols-[1fr_1fr_auto]">
                {curProduct && sizes && sizes.item === curItem?.id && (
                  <div className="md:col-span-3" data-testid="size-panel" data-state={sizes.state}>
                    {sizeReady ? (
                      <>
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <p className="font-display text-lg font-bold">{t('sizeOnYou')}</p>
                          <p className="text-xs text-ivory/55">{t('sizeHow')}</p>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2.5" role="radiogroup" aria-label={t('sizeOnYou')}>
                          {sizes.fit!.sizes.map((r) => {
                            const on = r.size === sizeSel, best = r.size === sizes.fit!.recommended.size
                            return (
                              <button key={r.size} type="button" role="radio" aria-checked={on} data-size={r.size} data-verdict={r.verdict}
                                onClick={() => { setSizeSel(r.size); if (compareSel === r.size) setCompareSel(otherSize(r.size)) }}
                                className={cn('relative grid min-h-16 min-w-[4.5rem] place-items-center rounded-2xl px-4 pb-2 pt-2.5 font-display text-xl font-bold transition-all duration-150 active:translate-y-[3px]',
                                  on ? 'bg-ivory text-ink shadow-[0_5px_0_#b97c14] ring-2 ring-marigold' : 'bg-ivory/10 text-ivory shadow-[0_5px_0_rgba(0,0,0,0.45)] hover:-translate-y-0.5 hover:bg-ivory/15')}>
                                {r.size}
                                <span className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold">
                                  <span className={cn('size-2 rounded-full', r.verdict === 'green' ? 'bg-[#2fd08f]' : r.verdict === 'amber' ? 'bg-marigold' : 'bg-kumkum')} aria-hidden />
                                  {r.score}
                                </span>
                                {best && <span className="absolute -right-2 -top-2.5 rounded-full bg-marigold px-2 py-0.5 text-[10px] font-bold text-ink shadow" data-testid="size-best">{t('sizeBest')}</span>}
                              </button>
                            )
                          })}
                        </div>
                        {sizeResult(sizeSel) && (
                          <p className="mt-3 text-sm text-ivory/80" data-testid="size-summary">
                            {sizeResult(sizeSel)!.summary}{sizeResult(sizeSel)!.alteration ? ` ${sizeResult(sizeSel)!.alteration}` : ''}
                          </p>
                        )}
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <button type="button" aria-pressed={fitMap} onClick={() => setFitMap((v) => !v)} data-testid="fit-map"
                            className={cn('min-h-11 rounded-full px-4 text-sm font-bold shadow-[0_3px_0_rgba(0,0,0,0.4)] active:translate-y-[2px]', fitMap ? 'bg-ivory text-ink' : 'bg-ivory/10 hover:bg-ivory/15')}>{t('fitMap')}</button>
                          <button type="button" aria-pressed={!!compareSel} onClick={() => setCompareSel((v) => (v ? null : otherSize(sizeSel)))} data-testid="compare-sizes"
                            className={cn('min-h-11 rounded-full px-4 text-sm font-bold shadow-[0_3px_0_rgba(0,0,0,0.4)] active:translate-y-[2px]', compareSel ? 'bg-[#4c8dff] text-white' : 'bg-ivory/10 hover:bg-ivory/15')}>{t('compare')}</button>
                          {fitMap && (
                            <span className="ml-1 flex flex-wrap gap-3 text-xs font-semibold text-ivory/80" data-testid="fit-legend">
                              {([['snug', 'zoneSnug'], ['ideal', 'zoneIdeal'], ['relaxed', 'zoneLoose']] as const).map(([k, w]) => (
                                <span key={k} className="flex items-center gap-1.5"><span className="size-3 rounded-sm" style={{ background: ZONE_COLOUR[k] }} aria-hidden />{t(w)}</span>
                              ))}
                            </span>
                          )}
                        </div>
                        {compareSel && (
                          <div className="mt-3 grid gap-2 sm:grid-cols-[auto_1fr] sm:items-center">
                            <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={t('compareWith')}>
                              <span className="text-sm font-bold text-ivory/60">{t('compareWith')}</span>
                              {sizes.fit!.sizes.filter((r) => r.size !== sizeSel).map((r) => (
                                <button key={r.size} type="button" role="radio" aria-checked={compareSel === r.size} data-compare={r.size} onClick={() => setCompareSel(r.size)}
                                  className={cn('min-h-10 min-w-10 rounded-full px-3 text-sm font-bold', compareSel === r.size ? 'bg-[#4c8dff] text-white' : 'bg-ivory/10 text-ivory/75 hover:bg-ivory/15')}>{r.size}</button>
                              ))}
                            </div>
                            <label className="flex items-center gap-2 text-xs font-bold text-ivory/60">{t('divider')}
                              <input type="range" min={0.1} max={0.9} step={0.01} value={divider} onChange={(e) => setDivider(+e.target.value)} className="w-full accent-[#4c8dff]" data-testid="divider" />
                            </label>
                          </div>
                        )}
                      </>
                    ) : sizes.state === 'loading' ? (
                      <p className="text-sm text-ivory/60">{t('sizeLoading')}</p>
                    ) : (
                      <p className="flex flex-wrap items-center gap-3 text-sm text-ivory/75">
                        {t(sizes.state === 'signin' ? 'sizeSignIn' : sizes.state === 'scan' ? 'sizeScan' : 'sizeNoChart')}
                        {sizes.state === 'signin' && <a href="/signin" className="inline-flex min-h-10 items-center rounded-full bg-marigold px-4 font-bold text-ink">{t('signIn')}</a>}
                        {sizes.state === 'scan' && <a href="/studio/scan" className="inline-flex min-h-10 items-center rounded-full bg-marigold px-4 font-bold text-ink">{t('doScan')}</a>}
                      </p>
                    )}
                  </div>
                )}
                {!sizeReady && <>
                <label className="grid gap-1.5 text-sm font-bold">
                  <span className="flex justify-between"><span>{t('fit')}</span><span className="text-ivory/55">{t(fit.ease < 0.97 ? 'snug' : fit.ease > 1.06 ? 'loose' : 'regular')}</span></span>
                  <input type="range" min={0.88} max={1.2} step={0.01} value={fit.ease} onChange={(e) => setFit((f) => ({ ...f, ease: +e.target.value }))} className="accent-marigold" />
                </label>
                <label className="grid gap-1.5 text-sm font-bold">
                  <span className="flex justify-between"><span>{t('length')}</span><span className="text-ivory/55">{Math.round(fit.length * 100)}%</span></span>
                  <input type="range" min={0.8} max={1.25} step={0.01} value={fit.length} onChange={(e) => setFit((f) => ({ ...f, length: +e.target.value }))} className="accent-marigold" />
                </label>
                </>}
                <div className="flex flex-wrap items-center gap-2 md:col-span-3" role="radiogroup" aria-label={t('sleeves')}>
                  <span className="mr-1 text-sm font-bold text-ivory/60">{t('sleeves')}</span>
                  {(['auto', 'short', 'long', 'none'] as const).map((v) => (
                    <button key={v} role="radio" aria-checked={fit.sleeves === v} onClick={() => setFit((f) => ({ ...f, sleeves: v }))}
                      className={cn('min-h-10 rounded-full px-4 text-sm font-bold', fit.sleeves === v ? 'bg-ivory text-ink' : 'bg-ivory/10 text-ivory/70 hover:bg-ivory/15')}>{t(`sleeve.${v}`)}</button>
                  ))}
                </div>
                {current && (
                  <label className="flex min-h-10 cursor-pointer flex-wrap items-center gap-2 text-sm font-bold md:col-span-3">
                    <span className="inline-flex min-h-10 items-center gap-2 rounded-full bg-ivory/10 px-4 hover:bg-ivory/15"><ImageUp className="size-4" aria-hidden /> {current.garment.back && current.hasBackPhoto ? t('changeBack') : t('addBack')}</span>
                    <span className="font-normal text-ivory/55">{current.hasBackPhoto ? t('backShown') : t('backShownFabric')}</span>
                    <input type="file" accept="image/*" className="sr-only" data-testid="back-input" disabled={!!busy}
                      onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) await addBack(f) }} />
                  </label>
                )}
                <div className="flex flex-wrap gap-2 md:col-span-3" role="group" aria-label={t('realism')}>
                  {([['light', t('light')], ['handsInFront', t('hands')], ['physics', t('physics')]] as [keyof Look, string][]).map(([k, label]) => (
                    <button key={k} aria-pressed={look[k]} onClick={() => setLook((l) => ({ ...l, [k]: !l[k] }))}
                      className={cn('inline-flex min-h-10 items-center gap-2 rounded-full px-4 text-sm font-bold transition-colors', look[k] ? 'bg-marigold text-ink' : 'bg-ivory/10 text-ivory/70 hover:bg-ivory/15')}>
                      <span className={cn('size-2 rounded-full', look[k] ? 'bg-ink' : 'bg-ivory/40')} />{label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button onClick={() => setShow((s) => !s)} aria-pressed={!show} className="grid size-12 place-items-center rounded-2xl bg-ivory/10 transition-colors hover:bg-ivory/20" aria-label={show ? t('hideCloth') : t('showCloth')}>
                    {show ? <Eye className="size-5" aria-hidden /> : <EyeOff className="size-5" aria-hidden />}
                  </button>
                  {!photoMode && (
                    <button onClick={() => start(facing === 'user' ? 'environment' : 'user')} className="grid size-12 place-items-center rounded-2xl bg-ivory/10 transition-colors hover:bg-ivory/20" aria-label={t('switchCam')}>
                      <RefreshCw className="size-5" aria-hidden />
                    </button>
                  )}
                  <button onClick={() => { stop(); setPhotoMode(null) }} className="grid size-12 place-items-center rounded-2xl bg-ivory/10 transition-colors hover:bg-ivory/20" aria-label={photoMode ? t('closePhoto') : t('camOff')}>
                    <CameraOff className="size-5" aria-hidden />
                  </button>
                  <button onClick={snapshot} className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-marigold px-5 font-bold text-ink transition-transform hover:-translate-y-0.5 active:scale-95">
                    <Download className="size-4" aria-hidden /> Save photo
                  </button>
                </div>
                {features.realisticTryOn && <div className="flex flex-wrap items-center gap-3 border-t border-ivory/10 pt-4 md:col-span-3">
                  {me ? (
                    <>
                      {!current?.category && (
                        <select aria-label={t('aiType')} value={aiCat} onChange={(e) => setAiCat(e.target.value)} className="min-h-12 rounded-2xl bg-ivory/10 px-3 font-bold text-ivory">
                          <option value="upper_body" className="text-ink">{t('aiTop')}</option>
                          <option value="dresses" className="text-ink">{t('aiDress')}</option>
                          <option value="lower_body" className="text-ink">{t('aiPants')}</option>
                        </select>
                      )}
                      <div role="radiogroup" aria-label={t('quality')} className="inline-flex rounded-2xl bg-ivory/10 p-1">
                        {([['fast', t('fast')], ['full', t('best')]] as const).map(([v, l]) => (
                          <button key={v} role="radio" aria-checked={quality === v} onClick={() => setQuality(v)}
                            className={cn('min-h-10 rounded-xl px-3 text-sm font-bold', quality === v ? 'bg-ivory text-ink' : 'text-ivory/70')}>{l}</button>
                        ))}
                      </div>
                      <label className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full bg-ivory/10 px-4 text-sm font-bold">
                        <input type="checkbox" checked={autoAi} onChange={(e) => { autoCam.current = e.target.checked; setAutoAi(e.target.checked) }} className="size-4 accent-[#F0A830]" /> {t('auto')}
                      </label>
                      <button onClick={makeRealistic} disabled={!current || ai?.busy} className="inline-flex min-h-12 items-center gap-2 rounded-2xl bg-gradient-to-r from-kumkum to-marigold px-5 font-bold text-ink shadow-lg transition-transform hover:-translate-y-0.5 active:scale-95 disabled:opacity-60">
                        <Sparkles className="size-4" aria-hidden /> {ai?.busy ? t('making') : t('makeReal')}
                      </button>
                      <span className="text-sm text-ivory/55">{quality === 'fast' ? t('min1') : t('min15')} {t('bestIn')}</span>
                    </>
                  ) : <span className="text-sm text-ivory/60">{t('signInAi')}</span>}
                </div>}
              </div>
            )}
          </div>
        </div>

        {!me && (
          <div className="mt-12 flex flex-col items-center gap-4 rounded-[32px] bg-ivory/5 p-8 text-center ring-1 ring-ivory/10 md:flex-row md:justify-between md:text-left">
            <div className="flex items-center gap-4">
              <Shirt className="size-10 text-marigold" aria-hidden />
              <p className="text-lg">{t.rich('wantFit', { b: (x) => <strong>{x}</strong> })}</p>
            </div>
            <MagneticButton to="/join">{t('createProfile')} <Sparkles className="size-4" aria-hidden /></MagneticButton>
          </div>
        )}
      </div>
    </section>
  )
}
