# BiiPod TV Box — ProGuard / R8 rules

# Kotlinx Serialization
-keepattributes *Annotation*, InnerClasses, Signature, EnclosingMethod
-dontnote kotlinx.serialization.AnnotationsKt
-keepclassmembers class kotlinx.serialization.json.** { *** Companion; }
-keepclasseswithmembers class kotlinx.serialization.json.** { kotlinx.serialization.KSerializer serializer(...); }
-keep,includedescriptorclasses class com.biipod.tv.data.**$$serializer { *; }
-keepclassmembers class com.biipod.tv.data.** { *** Companion; }
-keepclasseswithmembers class com.biipod.tv.data.** { kotlinx.serialization.KSerializer serializer(...); }

# NewPipeExtractor + Rhino JS + Protobuf + NanoJSON + Jsoup (tránh R8 cắt lớp dùng reflection khi trích xuất YouTube)
-keep class org.schabi.newpipe.** { *; }
-keep class org.mozilla.javascript.** { *; }
-keep class com.grack.nanojson.** { *; }
-keep class org.jsoup.** { *; }
-keep class com.google.protobuf.** { *; }
-dontwarn org.mozilla.javascript.**
-dontwarn org.schabi.newpipe.**
-dontwarn org.jsoup.**
-dontwarn com.grack.nanojson.**
-dontwarn com.google.protobuf.**
-dontwarn javax.script.**

# Ktor / OkHttp / Media3
-dontwarn io.ktor.**
-dontwarn okhttp3.**
-dontwarn okio.**
-dontwarn javax.annotation.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
-dontwarn java.lang.invoke.StringConcatFactory

# ZXing QR code generator
-dontwarn com.google.zxing.**
