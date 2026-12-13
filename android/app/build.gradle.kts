plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "com.gymtracker.app"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.gymtracker.app"
        minSdk = 23
        targetSdk = 34 // < 35 : pas d'affichage bord-à-bord forcé, la mise en page web reste correcte
        versionCode = 2
        versionName = "1.1"
    }

    // Clé de signature FIXE (gym.jks) : sans elle, chaque compilation GitHub produirait une signature
    // différente et Android refuserait de mettre l'appli à jour par-dessus la version installée.
    // Usage personnel uniquement : garde le dépôt GitHub en privé puisque cette clé y figure.
    signingConfigs {
        create("release") {
            storeFile = file("gym.jks")
            storePassword = "gymtracker"
            keyAlias = "gym"
            keyPassword = "gymtracker"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("release")
        }
    }

    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }

    // L'interface web (dossier ../../public) est embarquée telle quelle dans l'appli.
    sourceSets["main"].assets.srcDirs("../../public")
}

dependencies {
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.documentfile:documentfile:1.0.1")
    implementation("androidx.webkit:webkit:1.12.1")
    implementation("com.google.android.gms:play-services-code-scanner:16.1.0")
}
