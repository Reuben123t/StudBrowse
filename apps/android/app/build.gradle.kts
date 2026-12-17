plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }
android {
 namespace = "org.studbrowse"
 compileSdk = 36
 compileOptions {
  sourceCompatibility = JavaVersion.VERSION_17
  targetCompatibility = JavaVersion.VERSION_17
 }
 kotlinOptions { jvmTarget = "17" }
 defaultConfig { applicationId = "org.studbrowse"; minSdk = 26; targetSdk = 35; versionCode = 1; versionName = "0.1" }
}

